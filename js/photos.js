/**
 * 照片：加载、做成高质感拍立得金框相片、沿树身螺旋排布，支持主题换色与替换重传。
 */
import * as THREE from 'three';
import { CONFIG, CUSTOM, getActiveTheme } from './config.js';
import { mainGroup, getMaxAnisotropy } from './scene.js';
import { Particle, particleSystem } from './particle.js';
import { createRomanticPolaroidTexture } from './utils.js';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const photoMeshGroup = new THREE.Group();
const textureLoader = new THREE.TextureLoader();

const FRAME_GEO = new THREE.BoxGeometry(1.42, 1.56, 0.05);
const FRAME_MAT = new THREE.MeshStandardMaterial({
    color: CONFIG.colors.champagneGold,
    metalness: 0.6,
    roughness: 0.3,
    emissive: CONFIG.colors.champagneGold,
    emissiveIntensity: 0.12,
});

let layoutQueued = false;
let hasReplacedDefaults = false;
let focusCursor = 0;

export function initPhotos() {
    FRAME_MAT.color.setHex(getActiveTheme().primary);
    mainGroup.add(photoMeshGroup);
}

export function updatePhotoTheme(theme) {
    FRAME_MAT.color.setHex(theme.primary);
    FRAME_MAT.emissive.setHex(theme.primary);
}

export function photoCount() {
    return photoMeshGroup.children.length;
}

export function pickNextPhotoMesh() {
    const photos = particleSystem.filter((p) => p.type === 'PHOTO');
    if (!photos.length) return null;
    const target = photos[focusCursor % photos.length].mesh;
    focusCursor = (focusCursor + 1) % photos.length;
    return target;
}

export function clearAllPhotos() {
    const geos = new Set();
    const mats = new Set();
    for (let i = particleSystem.length - 1; i >= 0; i--) {
        if (particleSystem[i].type === 'PHOTO') {
            const p = particleSystem[i];
            p.mesh.traverse((child) => {
                if (child.isMesh && child.material && child.material !== FRAME_MAT) {
                    if (child.material.map) child.material.map.dispose();
                    mats.add(child.material);
                    geos.add(child.geometry);
                }
            });
            photoMeshGroup.remove(p.mesh);
            particleSystem.splice(i, 1);
        }
    }
    mats.forEach((m) => m.dispose());
    geos.forEach((g) => g.dispose());
    focusCursor = 0;
}

export async function loadInitialPhotos() {
    if (CUSTOM.giftId) {
        // 客户专属链接：有照片就挂树，没传照片就保持纯净发光圣诞树（绝不回退显示样板片）
        if (Array.isArray(CUSTOM.photos) && CUSTOM.photos.length) {
            await Promise.all(
                CUSTOM.photos.map((item) => loadPhoto(item.url, item.caption || 'Merry Christmas · 2026'))
            );
        }
        return;
    }

    const local = await readManifest();
    if (local.length) {
        await Promise.all(local.map((name) => loadPhoto(`./images/${name}`)));
    }

    if (photoCount() === 0) {
        for (let i = 0; i < CONFIG.photos.placeholderCount; i++) {
            addPhotoToScene(createRomanticPolaroidTexture(i), true);
        }
    }
}

async function readManifest() {
    try {
        const res = await fetch('./images/manifest.json', { cache: 'no-cache' });
        if (!res.ok) return [];
        const list = await res.json();
        return Array.isArray(list) ? list.filter((n) => typeof n === 'string') : [];
    } catch {
        return [];
    }
}

function loadImageOnce(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        if ('fetchPriority' in img) img.fetchPriority = 'high';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`load error: ${url}`));
        img.src = url;
    });
}

async function loadImageWithRetry(url, retries = 2) {
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const targetUrl =
                attempt === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}_r=${attempt}`;
            return await loadImageOnce(targetUrl);
        } catch {
            if (attempt < retries) {
                await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
            }
        }
    }
    return null;
}

async function loadPhoto(url, caption = 'Merry Christmas · 2026') {
    const img = await loadImageWithRetry(url, 2);
    if (!img) {
        console.warn(`[tree] 照片加载失败：${url}`);
        return false;
    }
    addPhotoToScene(decorateAsPolaroid(img, caption), true);
    return true;
}

/** 把用户上传的任意比例照片包装成带奶油白底边的超清拍立得卡片纹理（自动居中裁剪+防变形） */
function decorateAsPolaroid(img, caption = 'Merry Christmas · 2026') {
    const W = 768;
    const H = 870;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = '#f8f4ec';
    ctx.fillRect(0, 0, W, H);

    const pad = 44;
    const boxW = W - pad * 2;
    const boxH = W - pad * 2;

    const srcAspect = img.width / img.height;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (srcAspect > 1) {
        sw = img.height;
        sx = (img.width - sw) / 2;
    } else {
        sh = img.width;
        sy = (img.height - sh) / 2;
    }

    ctx.drawImage(img, sx, sy, sw, sh, pad, pad, boxW, boxH);

    ctx.strokeStyle = 'rgba(180, 145, 75, 0.32)';
    ctx.lineWidth = 3;
    ctx.strokeRect(pad, pad, boxW, boxH);

    ctx.fillStyle = '#4e3f2e';
    ctx.font = 'italic 30px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.fillText(caption, W / 2, H - 58);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = getMaxAnisotropy();
    return tex;
}

export function addPhotoToScene(texture, isPrebakedPolaroid = true) {
    if (photoCount() >= CONFIG.photos.maxCount) {
        texture.dispose();
        return false;
    }

    texture.anisotropy = getMaxAnisotropy();

    const width = 1.28;
    const height = isPrebakedPolaroid ? 1.44 : 1.28;

    const frame = new THREE.Mesh(FRAME_GEO, FRAME_MAT);
    frame.scale.set(1, 1, 1);

    const photoGeo = new THREE.PlaneGeometry(width, height);
    const photoMat = new THREE.MeshBasicMaterial({ map: texture });

    // 正反双面贴图：星云旋转到背面时也能看见照片，不出现灰白背板
    const photoFront = new THREE.Mesh(photoGeo, photoMat);
    photoFront.position.z = 0.036;

    const photoBack = new THREE.Mesh(photoGeo, photoMat);
    photoBack.position.z = -0.036;
    photoBack.rotation.y = Math.PI;

    const group = new THREE.Group();
    group.add(frame, photoFront, photoBack);
    group.scale.setScalar(0.72);

    photoMeshGroup.add(group);
    particleSystem.push(new Particle(group, 'PHOTO'));

    queueLayout();
    return true;
}

function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    queueMicrotask(() => {
        layoutQueued = false;
        updatePhotoLayout();
    });
}

export function updatePhotoLayout() {
    const photos = particleSystem.filter((p) => p.type === 'PHOTO');
    if (!photos.length) return;

    const fullH = CONFIG.particles.treeHeight;
    const h = fullH * 0.88;
    const stepY = h / photos.length;

    photos.forEach((p, i) => {
        const y = -h / 2 + stepY * i + stepY / 2;
        const normalizedH = (y + fullH / 2) / fullH;

        const r = Math.max(CONFIG.particles.treeRadius * (1.0 - normalizedH), 1.2) + 3.1;
        const angle = normalizedH * Math.PI * 2 * CONFIG.photos.loops + i * GOLDEN_ANGLE;

        p.posTree.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    });
}

export function handleImageUpload(event) {
    const files = Array.from(event.target.files || []).filter((f) => f.type.startsWith('image/'));
    event.target.value = '';
    if (!files.length) return;

    // 首次上传自己的照片时，自动清掉默认示例卡，让整棵树全是客户自己的合照！
    if (!hasReplacedDefaults) {
        clearAllPhotos();
        hasReplacedDefaults = true;
    }

    const room = CONFIG.photos.maxCount - photoCount();
    if (room <= 0) return;

    files.slice(0, room).forEach((file, idx) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const label = `Memory #${String(photoCount() + idx + 1).padStart(2, '0')} · 2026.12`;
            const polaroidTex = decorateAsPolaroid(img, label);
            addPhotoToScene(polaroidTex, true);
            URL.revokeObjectURL(url);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
        };
        img.src = url;
    });
}
