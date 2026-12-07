/**
 * 嵌在树身里的小礼物盒：圆角丝绒盒体 + 金属缎带 + 顶部蝴蝶结，
 * 盒外罩一层荧光光晕并随呼吸脉动；散开成星云时跟着树一起螺旋炸开。
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { mainGroup, clock } from './scene.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getTreeMorph } from './tree.js';

const BOX_COLORS = [0x8e1020, 0x6f0d1a, 0x24503c, 0x1d3a63, 0xece0c8, 0xa8813a];
const RIBBON_COLORS = [0xdcb45f, 0xf2ead6, 0xc79a3f];

const bodyGeo = new RoundedBoxGeometry(1, 1, 1, 3, 0.09);
const ribbonGeo = new THREE.BoxGeometry(1, 1, 1);
const knotGeo = new THREE.SphereGeometry(1, 12, 10);
const loopGeo = new THREE.TorusGeometry(1, 0.22, 8, 18);

let glowTex = null;
function getGlowTex() {
    if (glowTex) return glowTex;
    const S = 128;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.4)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    glowTex = new THREE.CanvasTexture(c);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    return glowTex;
}

let feltTex = null;
function getFeltTex() {
    if (feltTex) return feltTex;
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    // 底子压到 ~85% 亮度，再撒细绒噪点，布面才不会塑料感
    ctx.fillStyle = '#d9d4cf';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 14000; i++) {
        const g = 130 + Math.floor(Math.random() * 125);
        ctx.fillStyle = `rgba(${g},${g},${g},0.13)`;
        ctx.fillRect(Math.random() * S, Math.random() * S, 1.6, 1.6);
    }
    feltTex = new THREE.CanvasTexture(c);
    feltTex.colorSpace = THREE.SRGBColorSpace;
    feltTex.wrapS = THREE.RepeatWrapping;
    feltTex.wrapT = THREE.RepeatWrapping;
    feltTex.repeat.set(2, 2);
    return feltTex;
}

function makeGift(size, height, bodyColor, ribbonColor) {
    const wrap = new THREE.Group();

    // 盒体：丝绒包布——用 sheen 织物高光 + 细绒凹凸，只有一点点自发光托底
    const bodyMat = new THREE.MeshPhysicalMaterial({
        color: bodyColor,
        map: getFeltTex(),
        bumpMap: getFeltTex(),
        bumpScale: 0.022,
        roughness: 0.8,
        metalness: 0,
        sheen: 0.35,
        sheenColor: new THREE.Color(bodyColor).lerp(new THREE.Color(0xffffff), 0.3),
        sheenRoughness: 0.7,
        emissive: new THREE.Color(bodyColor).lerp(new THREE.Color(0xffffff), 0.1),
        emissiveIntensity: 0.1,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.scale.set(size, height, size);
    body.position.y = height / 2;
    wrap.add(body);

    // 缎带：金箔缎面，清漆层给一层柔和反射，而不是塑料镜面
    const ribbonMat = new THREE.MeshPhysicalMaterial({
        color: ribbonColor,
        roughness: 0.32,
        metalness: 0.45,
        clearcoat: 0.65,
        clearcoatRoughness: 0.3,
        emissive: ribbonColor,
        emissiveIntensity: 0.1,
    });

    const bandX = new THREE.Mesh(ribbonGeo, ribbonMat);
    bandX.scale.set(size * 1.03, height * 1.04, size * 0.13);
    bandX.position.y = height / 2;
    wrap.add(bandX);

    const bandZ = new THREE.Mesh(ribbonGeo, ribbonMat);
    bandZ.scale.set(size * 0.13, height * 1.03, size * 1.03);
    bandZ.position.y = height / 2;
    wrap.add(bandZ);

    // 顶部蝴蝶结：两片斜置的扁缎带花瓣 + 中心结
    const loopScale = size * 0.2;
    const loopL = new THREE.Mesh(loopGeo, ribbonMat);
    loopL.scale.set(loopScale * 0.62, loopScale, loopScale * 0.42);
    loopL.position.set(-size * 0.15, height + loopScale * 0.42, 0);
    loopL.rotation.set(0.25, 0, 0.7);
    wrap.add(loopL);

    const loopR = new THREE.Mesh(loopGeo, ribbonMat);
    loopR.scale.set(loopScale * 0.62, loopScale, loopScale * 0.42);
    loopR.position.set(size * 0.15, height + loopScale * 0.42, 0);
    loopR.rotation.set(0.25, 0, -0.7);
    wrap.add(loopR);

    const knot = new THREE.Mesh(knotGeo, ribbonMat);
    knot.scale.setScalar(size * 0.06);
    knot.position.y = height + loopScale * 0.34;
    wrap.add(knot);

    // 柔光：只留一层很淡的盒色雾光，避免糊成一片亮斑
    const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: getGlowTex(),
            color: new THREE.Color(bodyColor).lerp(new THREE.Color(0xffffff), 0.35),
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            opacity: 0,
        })
    );
    glow.position.y = height * 0.5;
    glow.scale.setScalar(Math.max(size, height) * 1.9);
    wrap.add(glow);

    // 蝴蝶结上的小星闪，像被树上的灯串照到
    const glint = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: getGlowTex(),
            color: 0xfff3d6,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            opacity: 0,
        })
    );
    glint.position.y = height + loopScale * 0.5;
    glint.scale.setScalar(size * 0.55);
    wrap.add(glint);

    return { wrap, bodyMat, ribbonMat, glow, glint, glowSize: Math.max(size, height) };
}

const giftStates = [];
let giftGroup = null;

export function createGifts() {
    const H = CONFIG.particles.treeHeight;
    const R = CONFIG.particles.treeRadius;
    const baseY = -H / 2;
    const group = new THREE.Group();
    const footCount = 8;
    const branchCount = 5;
    const total = footCount + branchCount;

    for (let i = 0; i < total; i++) {
        const isBranchGift = i >= footCount;
        let angle, r, y, size, height;

        if (!isBranchGift) {
            // 聚在树脚一圈，贴着星光环摆在地上
            angle = (i / footCount) * Math.PI * 2 + Math.random() * 0.45;
            r = R * (0.93 + Math.random() * 0.14);
            y = baseY - 0.74 + Math.random() * 0.04;
            size = 0.78 + Math.random() * 0.56;
            height = size * (0.72 + Math.random() * 0.35);
        } else {
            // 镶嵌在树身中下部枝条外沿的小巧精致礼物盒
            const bi = i - footCount;
            const hRatio = 0.16 + (bi / branchCount) * 0.44;
            angle = (bi / branchCount) * Math.PI * 2 + 0.6;
            r = (R * Math.pow(1 - hRatio, 1.05) + 0.4) * 0.92;
            y = baseY + H * hRatio;
            size = 0.42 + Math.random() * 0.16;
            height = size * (0.78 + Math.random() * 0.25);
        }

        const gift = makeGift(
            size,
            height,
            BOX_COLORS[i % BOX_COLORS.length],
            RIBBON_COLORS[(i + 2) % RIBBON_COLORS.length]
        );

        gift.wrap.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
        gift.wrap.rotation.y = -angle;
        gift.wrap.rotation.z = (Math.random() - 0.5) * 0.1;
        group.add(gift.wrap);

        // 散开目标：沿自身方位向外飞出的星云点
        const th = angle + (Math.random() - 0.5) * 0.7;
        const rr = 13 + Math.random() * 11;

        giftStates.push({
            obj: gift.wrap,
            bodyMat: gift.bodyMat,
            ribbonMat: gift.ribbonMat,
            glow: gift.glow,
            glint: gift.glint,
            glowSize: gift.glowSize,
            base: gift.wrap.position.clone(),
            baseRotY: gift.wrap.rotation.y,
            baseRotZ: gift.wrap.rotation.z,
            scatter: new THREE.Vector3(
                Math.cos(th) * rr,
                baseY + H * (0.08 + Math.random() * 0.8),
                Math.sin(th) * rr
            ),
            seed: Math.random(),
            delay: Math.min(1, 0.04 + Math.random() * 0.03),
        });
    }

    giftGroup = group;
    mainGroup.add(group);
    return group;
}

/** 每帧调用：13 个礼物盒跟随树的聚合进度（成树 ↔ 随星云炸开）并对荧光脉动 */
export function updateGifts() {
    if (!giftGroup) return;
    const morph = getTreeMorph();
    const t = clock.elapsedTime;

    for (const g of giftStates) {
        const raw = Math.min(1, Math.max(0, (morph - g.delay * 0.35) / 0.65));
        const mm = raw * raw * (3 - 2 * raw);

        const x = g.scatter.x + (g.base.x - g.scatter.x) * mm;
        const z = g.scatter.z + (g.base.z - g.scatter.z) * mm;
        const swirl = (1 - mm) * mm * 4.0 * (2.2 + g.seed * 2.4);
        const cs = Math.cos(swirl);
        const sn = Math.sin(swirl);

        g.obj.position.set(
            cs * x - sn * z,
            g.scatter.y + (g.base.y - g.scatter.y) * mm,
            sn * x + cs * z
        );
        g.obj.scale.setScalar(0.3 + 0.7 * mm);
        g.obj.rotation.y = g.baseRotY + (1 - mm) * (2.2 + g.seed * 3.5);
        g.obj.rotation.z = g.baseRotZ + (1 - mm) * (1.0 + g.seed * 2.0);

        const pulse = 0.7 + 0.3 * Math.sin(t * (0.9 + g.seed * 0.9) + g.seed * 40.0);
        g.bodyMat.emissiveIntensity = 0.08 + 0.04 * pulse;
        g.ribbonMat.emissiveIntensity = 0.08 + 0.05 * pulse;
        g.glow.material.opacity = 0.22 * mm * pulse;
        g.glow.scale.setScalar(g.glowSize * (1.9 + 0.3 * pulse) * (0.35 + 0.65 * mm));

        const twinkle = Math.pow(0.5 + 0.5 * Math.sin(t * (1.8 + g.seed * 2.2) + g.seed * 70.0), 3.0);
        g.glint.material.opacity = 0.7 * mm * twinkle;
        g.glint.scale.setScalar(g.glowSize * (0.3 + 0.25 * twinkle));
    }
}
