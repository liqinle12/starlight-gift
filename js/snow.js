/**
 * 飘雪：漫天细长的斜向雪痕 + 前后两层柔和散景雪片，
 * 仿参考视频里「暴雪夜 + 镜头光斑」的景深感。
 * 挂在 scene 而非 mainGroup 上，所以树旋转时雪不会跟着转。
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { scene, camera, renderer, clock } from './scene.js';

const AREA = { x: 100, y: 60, z: 60 };
const RESET_BELOW = -30;
const RESET_TO = 30;

let snowSystem = null;
let bokehSystem = null;
let bigBokehSystem = null;
let sparkleSystem = null;
let fineCount = 0;
let bokehCount = 0;
let bigCount = 0;
let fallSpeeds = null;
let swayAmounts = null;
let bokehSpeeds = null;
let bigSpeeds = null;

const uniforms = {
    uTime: { value: 0 },
    uSizeScale: { value: 1200 },
    uMap: { value: null },
};

const sparkleUniforms = {
    uTime: { value: 0 },
    uSizeScale: { value: 1200 },
};

/** 斜向细雪痕：一枚竖直压扁的软椭圆，纹理里就带一点倾角 */
function createStreakTexture() {
    const S = 64;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    ctx.translate(S / 2, S / 2);
    ctx.rotate(0.2);
    ctx.scale(0.22, 1);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, S * 0.46);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, S * 0.46, 0, Math.PI * 2);
    ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

function createBokehTexture() {
    const S = 128;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

const VERTEX_SHADER = /* glsl */ `
    uniform float uTime;
    uniform float uSizeScale;
    attribute float aSize;
    attribute float aSeed;
    varying float vAlpha;

    void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.65 + 0.35 * sin(uTime * (2.0 + aSeed * 4.0) + aSeed * 80.0);
        gl_PointSize = aSize * (0.7 + 0.4 * tw) * uSizeScale / -mv.z;
        vAlpha = 0.45 + 0.5 * tw;
    }
`;

const FRAGMENT_SHADER = /* glsl */ `
    uniform sampler2D uMap;
    varying float vAlpha;

    void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.87, 0.93, 1.0) * a, a);
    }
`;

function updateSizeScale() {
    const pr = renderer ? renderer.getPixelRatio() : 1;
    const fov = THREE.MathUtils.degToRad(camera ? camera.fov : 42);
    const scale = (window.innerHeight * pr * 0.5) / Math.tan(fov / 2);
    uniforms.uSizeScale.value = scale;
    sparkleUniforms.uSizeScale.value = scale;
}

/* ---------------- 远景十字星芒：仿参考页满天 ✦ 闪光 ---------------- */

const SPARKLE_VERTEX = /* glsl */ `
    uniform float uTime;
    uniform float uSizeScale;
    attribute float aSize;
    attribute float aSeed;
    varying float vAlpha;
    varying float vSeed;

    void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float pulse = pow(0.5 + 0.5 * sin(uTime * (0.6 + aSeed * 0.9) + aSeed * 120.0), 6.0);
        gl_PointSize = min(aSize * (0.55 + 0.8 * pulse) * uSizeScale / -mv.z, 48.0);
        vAlpha = 0.24 + 0.76 * pulse * (0.45 + 0.55 * aSeed);
        vSeed = aSeed;
    }
`;

const SPARKLE_FRAGMENT = /* glsl */ `
    varying float vAlpha;
    varying float vSeed;

    void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float core = exp(-d * d * 80.0);
        float rays = exp(-abs(p.x) * 90.0) * exp(-abs(p.y) * 6.5)
                   + exp(-abs(p.y) * 90.0) * exp(-abs(p.x) * 6.5);
        float a = (core + rays * 0.8) * smoothstep(0.5, 0.3, d) * vAlpha;
        if (a < 0.004) discard;
        vec3 col = mix(vec3(1.0, 0.94, 0.8), vec3(0.8, 0.9, 1.0), step(0.55, vSeed));
        gl_FragColor = vec4(col * a, a);
    }
`;

function createSkySparkles() {
    const count = Math.round(80 + CONFIG.particles.snowCount * 0.06);
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        positions[i * 3] = THREE.MathUtils.randFloatSpread(300);
        positions[i * 3 + 1] = 4 + Math.random() * 100;
        positions[i * 3 + 2] = -170 + Math.random() * 300;
        sizes[i] = 1.05 + Math.pow(Math.random(), 1.7) * 2.5;
        seeds[i] = Math.random();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    const material = new THREE.ShaderMaterial({
        uniforms: sparkleUniforms,
        vertexShader: SPARKLE_VERTEX,
        fragmentShader: SPARKLE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    sparkleSystem = new THREE.Points(geo, material);
    sparkleSystem.frustumCulled = false;
    scene.add(sparkleSystem);
}

function buildBokehLayer(count, size, opacity, zNear, zFar, speedBase, speedSpread) {
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        positions[i * 3] = THREE.MathUtils.randFloatSpread(AREA.x * 0.85);
        positions[i * 3 + 1] = THREE.MathUtils.randFloatSpread(AREA.y);
        positions[i * 3 + 2] = zNear + Math.random() * (zFar - zNear);
        speeds[i] = speedBase + Math.random() * speedSpread;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
        geo,
        new THREE.PointsMaterial({
            color: 0xe8f2ff,
            size,
            map: createBokehTexture(),
            transparent: true,
            opacity,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        })
    );
    points.frustumCulled = false;
    scene.add(points);
    return { points, speeds };
}

export function createSnow() {
    fineCount = Math.round(CONFIG.particles.snowCount * 2.4);
    const positions = new Float32Array(fineCount * 3);
    const sizes = new Float32Array(fineCount);
    const seeds = new Float32Array(fineCount);
    fallSpeeds = new Float32Array(fineCount);
    swayAmounts = new Float32Array(fineCount);

    for (let i = 0; i < fineCount; i++) {
        positions[i * 3] = THREE.MathUtils.randFloatSpread(AREA.x);
        positions[i * 3 + 1] = THREE.MathUtils.randFloatSpread(AREA.y);
        positions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(AREA.z);

        // 大部分是细雪痕，少数偏大，形成疏密层次
        sizes[i] = 0.5 + Math.pow(Math.random(), 2.0) * 0.85;
        seeds[i] = Math.random();
        fallSpeeds[i] = 7 + Math.random() * 13; // 单位/秒
        swayAmounts[i] = 0.2 + Math.random() * 0.7;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    uniforms.uMap.value = createStreakTexture();
    updateSizeScale();
    window.addEventListener('resize', updateSizeScale);

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    snowSystem = new THREE.Points(geometry, material);
    snowSystem.frustumCulled = false;
    scene.add(snowSystem);

    // 近景柔焦雪片：中号一层 + 大号一层，拉开前后景深
    bokehCount = Math.max(70, Math.round(CONFIG.particles.snowCount * 0.06));
    const mid = buildBokehLayer(bokehCount, 3.0, 0.42, 10, 40, 1.2, 1.8);
    bokehSystem = mid.points;
    bokehSpeeds = mid.speeds;

    bigCount = Math.max(20, Math.round(CONFIG.particles.snowCount * 0.02));
    const big = buildBokehLayer(bigCount, 5.4, 0.3, 16, 46, 0.8, 1.2);
    bigBokehSystem = big.points;
    bigSpeeds = big.speeds;

    createSkySparkles();
}

function wrapBokeh(points, speeds, zNear, zFar, dt) {
    const bp = points.geometry.attributes.position.array;
    const n = bp.length / 3;
    const t = clock.elapsedTime;
    for (let i = 0; i < n; i++) {
        bp[i * 3 + 1] -= speeds[i] * dt;
        bp[i * 3] += Math.sin(t * 0.6 + i * 1.7) * 0.25 * dt;
        if (bp[i * 3 + 1] < RESET_BELOW) {
            bp[i * 3] = THREE.MathUtils.randFloatSpread(AREA.x * 0.85);
            bp[i * 3 + 1] = RESET_TO;
            bp[i * 3 + 2] = zNear + Math.random() * (zFar - zNear);
        }
    }
    points.geometry.attributes.position.needsUpdate = true;
}

export function updateSnow(dt) {
    if (!snowSystem) return;

    uniforms.uTime.value = clock.elapsedTime;
    sparkleUniforms.uTime.value = clock.elapsedTime;

    const positions = snowSystem.geometry.attributes.position.array;
    const t = clock.elapsedTime;

    for (let i = 0; i < fineCount; i++) {
        positions[i * 3 + 1] -= fallSpeeds[i] * dt;
        positions[i * 3] += Math.sin(t * 2 + i) * swayAmounts[i] * dt;

        if (positions[i * 3 + 1] < RESET_BELOW) {
            positions[i * 3] = THREE.MathUtils.randFloatSpread(AREA.x);
            positions[i * 3 + 1] = RESET_TO;
            positions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(AREA.z);
        }
    }

    snowSystem.geometry.attributes.position.needsUpdate = true;

    if (bokehSystem) wrapBokeh(bokehSystem, bokehSpeeds, 10, 40, dt);
    if (bigBokehSystem) wrapBokeh(bigBokehSystem, bigSpeeds, 16, 46, dt);
}
