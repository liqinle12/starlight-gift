/**
 * 入口：搭好场景与星尘背景，配合火漆信封开场与八音盒唤醒整棵圣诞树。
 */
import { CONFIG, CUSTOM, STATE, THEMES, applyQuality, applyCSSTheme, applyGiftPayload, getActiveTheme } from './config.js';
import { initScene, updateSceneTheme, updateAurora, triggerCameraRecenter, updateCameraRecenter, composer, controls, mainGroup, clock } from './scene.js';
import { createTree, updateTree, updateTreeTheme } from './tree.js';
import { createSnow, updateSnow } from './snow.js';
import { createGifts, updateGifts } from './gifts.js';
import { initPhotos, loadInitialPhotos, updatePhotoTheme, pickNextPhotoMesh } from './photos.js';
import { updateParticles } from './particle.js';
import { initGestures, setPhotosReadyPromise } from './gestures.js';
import { initUI, hideLoader, setStatus } from './ui.js';
import { initDemo, isDemoMode, updateDemo } from './demo.js';
import { damp } from './utils.js';

export function setThemeByKey(themeKey) {
    if (!THEMES[themeKey]) return;
    CONFIG.themeKey = themeKey;
    const theme = getActiveTheme();
    applyCSSTheme(theme);
    updateSceneTheme(theme);
    updateTreeTheme(theme);
    updatePhotoTheme(theme);
}

function showExpiredState(status, message) {
    const loader = document.getElementById('loader');
    const cover = document.getElementById('gift-cover');
    const uiLayer = document.getElementById('ui-layer');
    const overlay = document.getElementById('expired-overlay');
    const titleEl = document.getElementById('expired-title');
    const descEl = document.getElementById('expired-desc');

    if (loader) loader.remove();
    if (cover) cover.hidden = true;
    if (uiLayer) uiLayer.hidden = true;

    if (titleEl) {
        titleEl.textContent = status === 410 ? '该专属圣诞树已暂停或过期' : '未找到该专属圣诞树';
    }
    if (descEl && message) {
        descEl.textContent = `${message}。如有疑问请联系送礼人或客服处理。`;
    }
    if (overlay) overlay.hidden = false;
}

async function boot() {
    const match = location.pathname.match(/^\/g\/([a-zA-Z0-9_-]{4,24})$/);
    if (match) {
        try {
            const res = await fetch(`/api/public/gifts/${encodeURIComponent(match[1])}`, { cache: 'no-store' });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok) {
                showExpiredState(res.status, payload.error);
                return;
            }
            applyGiftPayload(payload);
        } catch {
            showExpiredState(503, '网络暂时连接失败，请稍后刷新重试');
            return;
        }
    }

    const tier = applyQuality();
    applyCSSTheme(getActiveTheme());

    console.info(
        `[tree] 画质档位：${tier}（发光粒子 ${CONFIG.particles.treePoints} / 雪花 ${CONFIG.particles.snowCount}）`
    );

    initDemo(pickNextPhotoMesh);

    // 演示模式或显式跳过开场时直接聚成树
    if (isDemoMode() || CUSTOM.skipIntro) {
        STATE.mode = 'TREE';
        STATE.unwrapped = true;
    }

    initScene();
    createTree();
    createGifts();
    createSnow();
    initPhotos();
    initUI({
        onThemeChange: setThemeByKey,
        onUnwrapComplete: () => {
            setStatus('正在加载本地手势引擎…');
            initGestures();
        },
    });

    animate();
    hideLoader();

    // 绝对优先下载并挂树客户照片，彻底就绪后再后台预热手势模型，绝不抢带宽
    const photosReadyPromise = loadInitialPhotos();
    setPhotosReadyPromise(photosReadyPromise);

    if (STATE.unwrapped && !isDemoMode()) {
        setStatus('正在加载本地手势引擎…');
        initGestures();
    }
}

let lastFocusTarget = null;

function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.1);

    updateDemo(dt, pickNextPhotoMesh);

    if (STATE.mode === 'FOCUS' && STATE.focusTarget && STATE.focusTarget !== lastFocusTarget) {
        triggerCameraRecenter();
    }
    lastFocusTarget = STATE.mode === 'FOCUS' ? STATE.focusTarget : null;

    updateCameraRecenter(dt);
    controls.update();

    updateRotation(dt);

    mainGroup.updateMatrixWorld(true);

    updateParticles(dt, STATE.mode, STATE.focusTarget);
    updateSnow(dt);
    updateAurora();
    updateTree(dt);
    updateGifts();

    composer.render();
}

function updateRotation(dt) {
    // 柔和匀速自转（用户拖拽视角时暂停），俯仰角始终回正
    if (!STATE.userControllingCamera) {
        STATE.rotation.y += (STATE.mode === 'TREE' ? 0.30 : 0.10) * dt;
    }
    STATE.rotation.x += (0 - STATE.rotation.x) * damp(4.0, dt);

    mainGroup.rotation.y = STATE.rotation.y;
    mainGroup.rotation.x = STATE.rotation.x;
}

boot();
