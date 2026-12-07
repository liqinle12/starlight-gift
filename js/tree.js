/**
 * 发光粒子圣诞树：GPU 分层云杉 + 螺旋灯串 + 双层星轨底座环，
 * 搭配立体发光五角星顶、12 枚 3D 金色铃铛与 28 颗镜面红亮球挂件。
 */
import * as THREE from 'three';
import { CONFIG, STATE, getActiveTheme } from './config.js';
import { mainGroup, camera, renderer, clock } from './scene.js';
import { damp } from './utils.js';

const KIND_FOLIAGE = 0; // 枝叶微粒
const KIND_GLINT = 1;   // 枝尖十字星芒
const KIND_PEARL = 2;   // 螺旋灯串 & 星轨环
const KIND_CORE = 3;    // 树心暖光体积雾
const KIND_GROUND = 4;  // 地面星尘涟漪

let treePoints = null;
let starSprite = null;
let starHalo = null;
let starMesh3D = null;
let ornamentMesh = null;
let bellItems = [];
let bellGroup = null;
let bellMatRef = null;
let morph = 0; // 0 = 漫天星云，1 = 聚成圣诞树

const starTextures = {};
let glowTexture = null;

const uniforms = {
    uTime: { value: 0 },
    uMorph: { value: 0 },
    uSizeScale: { value: 1000 },
    uBrightness: { value: 1.0 },
    uInner: { value: new THREE.Color() },
    uOuter: { value: new THREE.Color() },
    uTip: { value: new THREE.Color() },
    uGarland: { value: new THREE.Color() },
    uGarlandRed: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uGarlandOn: { value: 1 },
};

const VERTEX_SHADER = /* glsl */ `
    uniform float uTime;
    uniform float uMorph;
    uniform float uSizeScale;
    uniform float uBrightness;
    uniform vec3 uInner;
    uniform vec3 uOuter;
    uniform vec3 uTip;
    uniform vec3 uGarland;
    uniform vec3 uGarlandRed;
    uniform vec3 uGround;
    uniform float uGarlandOn;

    attribute vec3 aScatter;
    attribute float aTone;
    attribute float aKind;
    attribute float aSize;
    attribute float aSeed;
    attribute float aDelay;

    varying vec3 vColor;
    varying float vKind;

    void main() {
        // 自下而上依次聚合（aDelay 0 = 树底先到，1 = 树顶最后到）
        float m = clamp((uMorph - aDelay * 0.35) / 0.65, 0.0, 1.0);
        m = m * m * (3.0 - 2.0 * m);

        // 散开态：星云缓慢漂浮
        vec3 drift = vec3(
            sin(uTime * 0.50 + aSeed * 41.0),
            cos(uTime * 0.40 + aSeed * 29.0),
            sin(uTime * 0.45 + aSeed * 17.0)
        ) * 0.7;
        vec3 p = mix(aScatter + drift, position, m);

        // 聚合 / 炸开途中叠加螺旋涡流（过程中段最强，两端为 0）
        float swirl = (1.0 - m) * m * 4.0 * (2.2 + aSeed * 2.4);
        // 地面星尘额外慢速旋转，形成流动涟漪
        if (aKind > 3.5) swirl += uTime * (0.05 + aSeed * 0.05);
        float cs = cos(swirl);
        float sn = sin(swirl);
        p.xz = mat2(cs, -sn, sn, cs) * p.xz;

        // 成树后枝尖随微风轻轻摆动
        p.x += sin(uTime * 1.3 + position.y * 0.6 + aSeed * 6.0) * 0.05 * aTone * m;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        float tw = 0.72 + 0.28 * sin(uTime * (1.4 + aSeed * 3.0) + aSeed * 60.0);
        float size = aSize;
        vec3 col;
        float alpha;

        if (aKind < 0.5) {
            col = mix(uInner, uOuter, smoothstep(0.05, 0.7, aTone));
            col = mix(col, uTip, smoothstep(0.9, 1.0, aTone));
            alpha = 0.28 * tw;
        } else if (aKind < 1.5) {
            float g = pow(0.5 + 0.5 * sin(uTime * (0.7 + aSeed * 1.5) + aSeed * 90.0), 8.0);
            col = uTip * 1.8;
            size *= 0.28 + 0.75 * g;
            alpha = 0.3 + 0.85 * g;
        } else if (aKind < 2.5) {
            col = mix(uGarland, uGarlandRed, step(0.90, aSeed));
            alpha = (0.42 + 0.18 * tw) * uGarlandOn;
            size *= uGarlandOn;
        } else if (aKind < 3.5) {
            col = uInner;
            alpha = 0.05 * tw;
        } else {
            float r = length(position.xz);
            float wave = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(r * 1.1 - uTime * 1.6), 3.0);
            col = uGround;
            alpha = 0.55 * wave * tw * m;
        }

        if (aKind < 0.5 || aKind > 2.5) alpha *= mix(0.75, 1.0, m);

        vColor = col * alpha * uBrightness;
        vKind = aKind;
        gl_PointSize = size * uSizeScale / max(1.0, -mv.z);
    }
`;

const FRAGMENT_SHADER = /* glsl */ `
    varying vec3 vColor;
    varying float vKind;

    void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        if (d > 0.5) discard;

        float a;
        if (vKind > 0.5 && vKind < 1.5) {
            float core = exp(-d * d * 90.0);
            float rays = exp(-abs(p.x) * 70.0) * exp(-abs(p.y) * 5.5)
                       + exp(-abs(p.y) * 70.0) * exp(-abs(p.x) * 5.5);
            a = (core + rays * 0.85) * smoothstep(0.5, 0.32, d);
        } else if (vKind > 1.5 && vKind < 2.5) {
            a = smoothstep(0.5, 0.3, d) * 0.7 + exp(-d * d * 45.0) * 0.6;
        } else {
            a = exp(-d * d * 16.0);
        }

        gl_FragColor = vec4(vColor * a, 1.0);
    }
`;

/* ---------------- 几何生成 ---------------- */

function gauss() {
    return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
}

function buildGeometry(total) {
    const H = CONFIG.particles.treeHeight;
    const R = CONFIG.particles.treeRadius;
    const baseY = -H / 2;
    const TIERS = 9;
    const tierSpan = 0.9 / TIERS;

    const pos = [];
    const scat = [];
    const tone = [];
    const kind = [];
    const size = [];
    const seed = [];
    const delay = [];

    const push = (x, y, z, t, k, s, dl) => {
        pos.push(x, y, z);
        const rr = 9 + Math.random() * 18;
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(2 * Math.random() - 1);
        scat.push(
            rr * Math.sin(ph) * Math.cos(th),
            rr * Math.cos(ph) * 0.75,
            rr * Math.sin(ph) * Math.sin(th)
        );
        tone.push(t);
        kind.push(k);
        size.push(s);
        seed.push(Math.random());
        delay.push(Math.min(1, Math.max(0, dl)));
    };

    const coneR = (h) => R * Math.pow(1 - h, 1.05) + 0.4;

    const foliageCount = Math.round(total * 0.68);
    const glintCount = Math.round(total * 0.008);
    const coreCount = Math.round(total * 0.04);
    const groundCount = Math.round(total * 0.11);

    // ---- 1. 树冠主体 ----
    for (let k = 0; k < foliageCount; k++) {
        const h = 0.015 + 0.955 * Math.pow(Math.random(), 1.25);
        const local = (h / tierSpan) % 1;
        const shelf = 1 - 0.18 * (1 - local);
        const depth = Math.sqrt(Math.random());
        const r = coneR(h) * shelf * (0.45 + 0.55 * depth);
        const a = Math.random() * Math.PI * 2;
        const y = baseY + H * h + (Math.random() - 0.5) * 0.5;
        const t = Math.min(1, 0.1 + 0.85 * Math.pow(depth, 1.4) + gauss() * 0.04);
        push(
            Math.cos(a) * r, y, Math.sin(a) * r,
            t, KIND_FOLIAGE,
            0.14 + Math.random() * 0.18,
            h + Math.random() * 0.02
        );
    }

    // 树顶尖梢
    for (let k = 0; k < Math.round(total * 0.012); k++) {
        const f = Math.random();
        const y = baseY + H * (0.9 + 0.1 * f);
        const rad = (1 - f) * 0.7 * Math.random();
        const a = Math.random() * Math.PI * 2;
        push(Math.cos(a) * rad, y, Math.sin(a) * rad, 0.5 + 0.5 * f, KIND_FOLIAGE, 0.16 + Math.random() * 0.16, 0.95);
    }

    // 枝头积雪
    const frostCount = Math.round(foliageCount * 0.22);
    for (let k = 0; k < frostCount; k++) {
        const band = Math.floor(Math.random() * (TIERS - 1));
        const local = 0.35 + Math.random() * 0.6;
        const h = band * tierSpan + local * tierSpan;
        const r = coneR(h) * (0.35 + 0.6 * Math.random());
        const a = Math.random() * Math.PI * 2;
        const y = baseY + H * h + 0.15 + Math.random() * 0.15;
        push(Math.cos(a) * r, y, Math.sin(a) * r, 1, KIND_FOLIAGE, 0.16 + Math.random() * 0.16, h);
    }

    // ---- 2. 外层十字星芒 ----
    for (let k = 0; k < glintCount; k++) {
        const h = 0.02 + Math.random() * 0.9;
        const r = coneR(h) * (0.85 + Math.random() * 0.15);
        const a = Math.random() * Math.PI * 2;
        push(Math.cos(a) * r, baseY + H * h, Math.sin(a) * r, 1, KIND_GLINT, 0.82 + Math.random() * 0.85, h);
    }

    // ---- 3. 树心暖光体积 ----
    for (let k = 0; k < coreCount; k++) {
        const h = 1 - Math.sqrt(Math.random());
        const y = baseY + H * h * 0.95;
        const rad = Math.sqrt(Math.random()) * R * (1 - h) * 0.5;
        const a = Math.random() * Math.PI * 2;
        push(Math.cos(a) * rad, y, Math.sin(a) * rad, 0, KIND_CORE, 0.7 + Math.random() * 0.8, h);
    }

    // ---- 4. 螺旋灯串 ----
    const STRANDS = 2;
    const TURNS = 4;
    const BEADS = 460;
    for (let st = 0; st < STRANDS; st++) {
        const phase = (st / STRANDS) * Math.PI * 2;
        for (let b = 0; b < BEADS; b++) {
            const u = b / (BEADS - 1);
            const h = 0.02 + u * 0.92;
            const r = coneR(h) * 1.03;
            const a = phase + u * TURNS * Math.PI * 2;
            const y = baseY + H * h + Math.sin(u * Math.PI * 2 * TURNS) * 0.05;
            push(Math.cos(a) * r, y, Math.sin(a) * r, 1, KIND_PEARL, 0.11 + Math.random() * 0.05, h);
        }
    }

    // ---- 5. 枝叶暖金点缀 ----
    for (let k = 0; k < Math.round(total * 0.03); k++) {
        const h = 0.03 + Math.random() * 0.82;
        const r = coneR(h) * (0.5 + 0.45 * Math.random());
        const a = Math.random() * Math.PI * 2;
        push(Math.cos(a) * r, baseY + H * h, Math.sin(a) * r, 1, KIND_PEARL, 0.09 + Math.random() * 0.05, h);
    }

    // ---- 6. 地面星尘涟漪 ----
    for (let k = 0; k < groundCount; k++) {
        const rad = 1.5 + 12 * Math.sqrt(Math.random());
        const a = Math.random() * Math.PI * 2;
        push(Math.cos(a) * rad, baseY - 0.8 + gauss() * 0.08, Math.sin(a) * rad, rad / 13, KIND_GROUND, 0.12 + Math.random() * 0.16, 0);
    }

    // ---- 6b. 树下双层同心星光环 ----
    const ringCount = Math.round(total * 0.034);
    for (let k = 0; k < ringCount; k++) {
        const a = (k / ringCount) * Math.PI * 2 + Math.random() * 0.05;
        const isOuter = k % 2 === 0;
        const rad = R * (isOuter ? 1.18 : 0.96) + (Math.random() - 0.5) * 0.18;
        push(
            Math.cos(a) * rad,
            baseY - 0.72 + gauss() * 0.04,
            Math.sin(a) * rad,
            1, KIND_PEARL, 0.09 + Math.random() * 0.05, 0.02
        );
    }

    // ---- 7. 28 颗镜面红亮球挂饰锚点 ----
    const ornaments = [];
    for (let k = 0; k < 28; k++) {
        const h = 0.06 + (k / 28) * 0.74 + Math.random() * 0.04;
        const r = coneR(h) * (0.84 + Math.random() * 0.12);
        const a = (k * 2.39996) + Math.random() * 0.35;
        ornaments.push({
            x: Math.cos(a) * r,
            y: baseY + H * h - 0.16,
            z: Math.sin(a) * r,
            r: 0.24 + Math.random() * 0.14,
        });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aScatter', new THREE.Float32BufferAttribute(scat, 3));
    geo.setAttribute('aTone', new THREE.Float32BufferAttribute(tone, 1));
    geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    geo.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    geo.setAttribute('aDelay', new THREE.Float32BufferAttribute(delay, 1));
    return { geo, ornaments };
}

/* ---------------- 顶部星芒 + 3D 立体镂空发光五角星 ---------------- */

function makeStarTexture(points) {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const cx = S / 2;

    const glow = ctx.createRadialGradient(cx, cx, 0, cx, cx, S / 2);
    glow.addColorStop(0, 'rgba(255,255,255,1)');
    glow.addColorStop(0.06, 'rgba(255,255,255,0.85)');
    glow.addColorStop(0.2, 'rgba(255,255,255,0.18)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, S, S);

    const drawRay = (angle, len, width) => {
        ctx.save();
        ctx.translate(cx, cx);
        ctx.rotate(angle);
        const g = ctx.createLinearGradient(0, 0, len, 0);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, -width);
        ctx.lineTo(len, 0);
        ctx.lineTo(0, width);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    };
    for (let i = 0; i < 4; i++) {
        const vertical = i % 2 === 1;
        drawRay((i * Math.PI) / 2, vertical ? S * 0.5 : S * 0.4, S * 0.022);
    }
    if (points === 8) {
        for (let i = 0; i < 4; i++) drawRay(Math.PI / 4 + (i * Math.PI) / 2, S * 0.24, S * 0.018);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

function getStarTexture(points) {
    if (!starTextures[points]) starTextures[points] = makeStarTexture(points);
    return starTextures[points];
}

function getGlowTexture() {
    if (glowTexture) return glowTexture;
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.32)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    glowTexture = new THREE.CanvasTexture(c);
    glowTexture.colorSpace = THREE.SRGBColorSpace;
    return glowTexture;
}

function createStar3DMesh(theme) {
    const outerR = 1.25;
    const innerR = 0.52;
    const shape = new THREE.Shape();

    for (let i = 0; i < 10; i++) {
        const angle = (i * Math.PI) / 5 + Math.PI / 2;
        const r = i % 2 === 0 ? outerR : innerR;
        const x = Math.cos(angle) * r;
        const y = Math.sin(angle) * r;
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
    }
    shape.closePath();

    const hole = new THREE.Path();
    for (let i = 0; i < 10; i++) {
        const angle = (i * Math.PI) / 5 + Math.PI / 2;
        const r = (i % 2 === 0 ? outerR : innerR) * 0.58;
        const x = Math.cos(angle) * r;
        const y = Math.sin(angle) * r;
        if (i === 0) hole.moveTo(x, y);
        else hole.lineTo(x, y);
    }
    hole.closePath();
    shape.holes.push(hole);

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.22,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.06,
        bevelSegments: 2,
    });
    geo.center();

    const mat = new THREE.MeshStandardMaterial({
        color: theme.starColor,
        emissive: theme.starColor,
        emissiveIntensity: 0.95,
        metalness: 0.9,
        roughness: 0.12,
        transparent: true,
        opacity: 0,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, CONFIG.particles.treeHeight / 2 + 0.9, 0);
    return mesh;
}

/* ---------------- 3D 金属金色铃铛 ---------------- */

function createGoldBells(H, coneR) {
    const baseY = -H / 2;
    const group = new THREE.Group();

    const profile = [
        new THREE.Vector2(0.01, 0.36),
        new THREE.Vector2(0.14, 0.34),
        new THREE.Vector2(0.22, 0.22),
        new THREE.Vector2(0.26, 0.02),
        new THREE.Vector2(0.36, -0.18),
        new THREE.Vector2(0.39, -0.22),
        new THREE.Vector2(0.32, -0.22),
        new THREE.Vector2(0.24, -0.02),
        new THREE.Vector2(0.02, 0.28),
    ];
    const bellGeo = new THREE.LatheGeometry(profile, 24);
    const ringGeo = new THREE.TorusGeometry(0.075, 0.022, 8, 16);
    const clapperGeo = new THREE.SphereGeometry(0.085, 10, 8);

    const goldMat = new THREE.MeshStandardMaterial({
        color: 0xffd56b,
        metalness: 0.92,
        roughness: 0.18,
        emissive: 0x664400,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0,
    });

    const items = [];
    const count = 12;

    for (let i = 0; i < count; i++) {
        const bell = new THREE.Group();
        const body = new THREE.Mesh(bellGeo, goldMat);
        const topRing = new THREE.Mesh(ringGeo, goldMat);
        topRing.position.y = 0.4;
        const clapper = new THREE.Mesh(clapperGeo, goldMat);
        clapper.position.y = -0.23;

        const glow = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: getGlowTexture(),
                color: 0xffe4a0,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                opacity: 0,
            })
        );
        glow.scale.setScalar(1.55);

        bell.add(body, topRing, clapper, glow);

        const h = 0.1 + (i / count) * 0.66 + (Math.random() - 0.5) * 0.04;
        const r = coneR(h) * (0.9 + Math.random() * 0.1);
        const a = (i / count) * Math.PI * 2 * 2.2 + 0.5;

        bell.position.set(Math.cos(a) * r, baseY + H * h, Math.sin(a) * r);
        group.add(bell);
        items.push({
            obj: bell,
            glow,
            scale: 0.85 + Math.random() * 0.3,
            seed: Math.random(),
        });
    }

    mainGroup.add(group);
    return { group, items, mat: goldMat };
}

/* ---------------- 对外接口 ---------------- */

function updateSizeScale() {
    const pr = renderer ? renderer.getPixelRatio() : 1;
    const fov = THREE.MathUtils.degToRad(camera ? camera.fov : 42);
    uniforms.uSizeScale.value = (window.innerHeight * pr * 0.5) / Math.tan(fov / 2);
}

export function createTree() {
    const theme = getActiveTheme();
    const H = CONFIG.particles.treeHeight;
    const R = CONFIG.particles.treeRadius;
    const coneR = (h) => R * Math.pow(1 - h, 1.05) + 0.4;

    const built = buildGeometry(CONFIG.particles.treePoints || 15000);
    const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    treePoints = new THREE.Points(built.geo, mat);
    treePoints.frustumCulled = false;
    mainGroup.add(treePoints);

    starSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: getStarTexture(theme.starPoints),
            color: theme.starColor,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        })
    );
    starSprite.position.set(0, H / 2 + 0.7, 0);
    mainGroup.add(starSprite);

    starHalo = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: getGlowTexture(),
            color: theme.starHalo || theme.starColor,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            opacity: 0,
        })
    );
    starHalo.position.copy(starSprite.position);
    starHalo.position.z -= 0.5;
    starHalo.scale.setScalar(15);
    mainGroup.add(starHalo);

    starMesh3D = createStar3DMesh(theme);
    mainGroup.add(starMesh3D);

    // 28 颗镜面红亮球挂饰（一次性写入静态实例矩阵）
    ornamentMesh = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 18, 14),
        new THREE.MeshPhysicalMaterial({
            color: theme.ornament || 0xb3121f,
            emissive: theme.ornamentEmissive || 0x220004,
            metalness: 0.5,
            roughness: 0.12,
            clearcoat: 1.0,
            clearcoatRoughness: 0.08,
            transparent: true,
            opacity: 0,
        }),
        built.ornaments.length
    );
    const _m4 = new THREE.Matrix4();
    const _q4 = new THREE.Quaternion();
    const _p = new THREE.Vector3();
    const _s = new THREE.Vector3();
    built.ornaments.forEach((o, i) => {
        _p.set(o.x, o.y, o.z);
        _q4.setFromEuler(new THREE.Euler(Math.random() * Math.PI, Math.random() * Math.PI, 0));
        _s.setScalar(o.r);
        _m4.compose(_p, _q4, _s);
        ornamentMesh.setMatrixAt(i, _m4);
    });
    ornamentMesh.instanceMatrix.needsUpdate = true;
    ornamentMesh.visible = false;
    mainGroup.add(ornamentMesh);

    // 12 枚 3D 金属金色铃铛
    const bells = createGoldBells(H, coneR);
    bellGroup = bells.group;
    bellItems = bells.items;
    bellMatRef = bells.mat;

    morph = STATE.mode === 'TREE' ? 1 : 0;
    uniforms.uMorph.value = morph;

    updateTreeTheme(theme);
    updateSizeScale();
    window.addEventListener('resize', updateSizeScale);
}

export function updateTreeTheme(theme) {
    uniforms.uInner.value.setHex(theme.treeInner);
    uniforms.uOuter.value.setHex(theme.treeOuter);
    uniforms.uTip.value.setHex(theme.treeTip);
    uniforms.uGarland.value.setHex(theme.garland);
    uniforms.uGarlandRed.value.setHex(theme.garlandRed || theme.garland);
    uniforms.uGround.value.setHex(theme.ground);
    uniforms.uGarlandOn.value = theme.garlandOn;

    if (starSprite) {
        starSprite.material.map = getStarTexture(theme.starPoints);
        starSprite.material.color.setHex(theme.starColor);
        starSprite.material.needsUpdate = true;
    }
    if (starHalo) {
        starHalo.material.color.setHex(theme.starHalo || theme.starColor);
    }
    if (starMesh3D) {
        starMesh3D.material.color.setHex(theme.starColor);
        starMesh3D.material.emissive.setHex(theme.starColor);
    }
    if (ornamentMesh) {
        ornamentMesh.material.color.setHex(theme.ornament || 0xb3121f);
        ornamentMesh.material.emissive.setHex(theme.ornamentEmissive || 0x220004);
    }
}

export function getTreeMorph() {
    return morph;
}

/** 每帧调用：推进聚合动画、立体顶星、镜面红球与金铃铛挂件 */
export function updateTree(dt) {
    if (!treePoints) return;

    const target = STATE.mode === 'TREE' ? 1 : 0;
    morph += (target - morph) * damp(1.9, dt);
    if (Math.abs(target - morph) < 0.001) morph = target;

    uniforms.uMorph.value = morph;
    const t = clock.elapsedTime;
    uniforms.uTime.value = t;

    const starAppear = THREE.MathUtils.smoothstep(morph, 0.55, 1.0);
    if (starSprite) {
        const pulse = 1 + 0.08 * Math.sin(t * 2.2);
        starSprite.scale.setScalar(9.6 * pulse * (0.15 + 0.85 * starAppear));
        starSprite.material.opacity = 0.35 + 0.65 * starAppear;

        if (starHalo) {
            starHalo.scale.setScalar(17 * pulse * (0.4 + 0.6 * starAppear));
            starHalo.material.opacity = 0.28 * starAppear;
        }
    }
    if (starMesh3D) {
        starMesh3D.visible = starAppear > 0.01;
        starMesh3D.scale.setScalar(0.35 + 0.65 * starAppear);
        starMesh3D.rotation.y = t * 0.7;
        starMesh3D.material.opacity = starAppear;
        starMesh3D.material.emissiveIntensity = 0.85 + 0.35 * Math.sin(t * 2.2);
    }

    const appear = THREE.MathUtils.smoothstep(morph, 0.55, 1.0);
    if (ornamentMesh) {
        ornamentMesh.visible = appear > 0.002;
        ornamentMesh.material.opacity = appear;
    }

    if (bellGroup && bellMatRef) {
        bellGroup.visible = appear > 0.002;
        if (bellGroup.visible) {
            bellMatRef.opacity = appear;
            for (const b of bellItems) {
                b.obj.scale.setScalar(b.scale * (0.35 + 0.65 * appear));
                b.obj.rotation.z = Math.sin(t * 2.1 + b.seed * 12.0) * 0.12;
                b.obj.rotation.x = Math.cos(t * 1.6 + b.seed * 9.0) * 0.06;
                b.glow.material.opacity = 0.28 * appear * (0.65 + 0.35 * Math.sin(t * 2.6 + b.seed * 20.0));
            }
        }
    }
}
