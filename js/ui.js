/**
 * 界面交互：火漆拆礼盒开场、八音盒控制、专属信笺弹窗、底部水晶控树栏、在线定制生成器。
 */
import { CONFIG, CUSTOM, STATE, hasGiftPhotos } from './config.js';
import { pickNextPhotoMesh } from './photos.js';
import { saveImage } from './capture.js';
import { isDemoMode } from './demo.js';
import { playUnwrapChime, startMusic, toggleMusic, isMusicPlaying } from './music.js';

const MODE_POETRY = {
    TREE: { en: 'OUR CHRISTMAS TREE', zh: '让美好，慢慢聚集' },
    SCATTER: { en: 'A SKY FULL OF MEMORIES', zh: '每一颗星，都有故事' },
    FOCUS: { en: 'MOMENT IN TIME', zh: '这一刻的回忆，刚好属于你' },
};

let statusEl = null;
let debugEl = null;
let poetryEnEl = null;
let poetryZhEl = null;
let onboardingEl = null;
let letterModalEl = null;
let posterModalEl = null;
let callbacks = {};

export function initUI(cbs = {}) {
    callbacks = cbs;
    statusEl = document.getElementById('status-info');
    debugEl = document.getElementById('debug-info');
    poetryEnEl = document.getElementById('poetry-en');
    poetryZhEl = document.getElementById('poetry-zh');
    onboardingEl = document.getElementById('onboarding');
    letterModalEl = document.getElementById('letter-modal');
    posterModalEl = document.getElementById('poster-modal');

    renderCustomTexts();
    setupGiftCover();
    setupActionDock();

    document.getElementById('onboarding-close')?.addEventListener('click', () => {
        if (onboardingEl) onboardingEl.hidden = true;
    });
    document.getElementById('letter-close')?.addEventListener('click', () => {
        if (letterModalEl) letterModalEl.hidden = true;
    });
    document.getElementById('poster-close')?.addEventListener('click', () => {
        if (posterModalEl) posterModalEl.hidden = true;
    });
    posterModalEl?.addEventListener('click', (e) => {
        if (e.target === posterModalEl) posterModalEl.hidden = true;
    });

    window.addEventListener('keydown', onKeyDown);
}

/** 同步收礼人、署名、主标题与祝福信笺内容 */
export function renderCustomTexts() {
    const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    };

    setTxt('cover-to-name', CUSTOM.to);
    setTxt('cover-from-name', `From · ${CUSTOM.from}`);
    setTxt('main-title', CUSTOM.title);
    setTxt('sub-dedication', `✦ To: ${CUSTOM.to} ✦`);
    setTxt('letter-to', `致 ${CUSTOM.to}：`);
    setTxt('letter-body', CUSTOM.msg);
    setTxt('letter-from', `—— ${CUSTOM.from}`);
    document.title = `To ${CUSTOM.to} · 专属 3D 星河圣诞树`;

    const withPhotos = hasGiftPhotos();
    document.querySelectorAll('[data-mode-btn="FOCUS"], [data-photo-only]').forEach((el) => {
        el.hidden = !withPhotos;
    });
    const coverDesc = document.getElementById('cover-desc');
    if (coverDesc && !withPhotos) {
        coverDesc.innerHTML =
            '这里藏着一棵由三千颗星尘凝结的圣诞树<br>' +
            '开启后可隔空 <strong>握拳聚树 · 张掌散星</strong>';
    }
}

/* ---------- 火漆信封拆礼盒仪式与免触控实拍倒计时 ---------- */

let gesturesBooted = false;
let shootTimers = [];

function clearShootTimers() {
    shootTimers.forEach((id) => clearTimeout(id));
    shootTimers = [];
}

function triggerUnwrap() {
    const cover = document.getElementById('gift-cover');
    if (!cover || STATE.unwrapped) return;
    STATE.unwrapped = true;

    // 关键：在用户点击的 0ms 同步栈内立即触发摄像头授权请求，绝不错过微信 User Activation！
    if (!gesturesBooted) {
        gesturesBooted = true;
        callbacks.onUnwrapComplete?.();
    }

    playUnwrapChime();
    startMusic(CUSTOM.song);
    updateMusicBtnUI();

    cover.classList.add('opening');

    // 0.35s 后满天星云轰然向中心汇聚成圣诞树！
    shootTimers.push(setTimeout(() => {
        STATE.mode = 'TREE';
        STATE.focusTarget = null;
        syncModeButtons();
    }, 350));

    shootTimers.push(setTimeout(() => {
        cover.hidden = true;
        cover.classList.remove('opening');
    }, 1050));
}

/**
 * 实拍神器：按 R（真摄像头手势）或 P（全自动卡点演戏模式）
 * 留出 3 秒让你从容左手举稳手机、右手伸到屏幕前，全程零鼠标操作！
 */
function startHandsFreeTake(autoPlayScript = false) {
    clearShootTimers();
    const cover = document.getElementById('gift-cover');
    const sealText = cover?.querySelector('.seal-text');

    onboardingEl.hidden = true;
    letterModalEl.hidden = true;
    document.body.classList.add('webcam-hidden');

    STATE.unwrapped = false;
    STATE.mode = 'SCATTER';
    STATE.focusTarget = null;
    syncModeButtons();

    if (cover) {
        cover.classList.remove('opening');
        cover.hidden = false;
    }

    // 趁按键事件先唤醒浏览器音频上下文
    startMusic(CUSTOM.song);
    updateMusicBtnUI();

    [3, 2, 1].forEach((sec, idx) => {
        shootTimers.push(setTimeout(() => {
            if (sealText) sealText.textContent = `举稳手机 · ${sec} 秒后自动拆开…`;
        }, idx * 1000));
    });

    shootTimers.push(setTimeout(() => {
        if (sealText) sealText.textContent = '轻触拆开圣诞星河';
        triggerUnwrap();

        if (autoPlayScript) {
            // 黄金 12 秒爆款剧本自动卡点切换（圣诞树 -> 星云 -> 抽回忆 -> 聚回圣诞树 -> 信笺）
            shootTimers.push(setTimeout(() => {
                STATE.mode = 'SCATTER';
                STATE.focusTarget = null;
                syncModeButtons();
            }, 3800));

            shootTimers.push(setTimeout(() => {
                if (!hasGiftPhotos()) return;
                const target = pickNextPhotoMesh();
                if (!target) {
                    setStatus('📸 正在加载专属合照，请稍候片刻…');
                    return;
                }
                STATE.mode = 'FOCUS';
                STATE.focusTarget = target;
                syncModeButtons();
            }, 6800));

            shootTimers.push(setTimeout(() => {
                STATE.mode = 'TREE';
                STATE.focusTarget = null;
                syncModeButtons();
            }, 10000));

            shootTimers.push(setTimeout(() => {
                letterModalEl.hidden = false;
            }, 12600));
        }
    }, 3000));
}

function setupGiftCover() {
    const cover = document.getElementById('gift-cover');
    const unwrapBtn = document.getElementById('unwrap-btn');

    if (isDemoMode() || CUSTOM.skipIntro) {
        cover.hidden = true;
        return;
    }

    unwrapBtn.addEventListener('click', triggerUnwrap);
}

/* ---------- 底部胶囊控树栏 ---------- */

function setupActionDock() {
    document.querySelectorAll('[data-mode-btn]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const m = btn.getAttribute('data-mode-btn');
            if (m === 'FOCUS') {
                if (!hasGiftPhotos()) return;
                const target = pickNextPhotoMesh();
                if (!target) {
                    setStatus('📸 正在加载专属合照，请稍候片刻…');
                    return;
                }
                STATE.mode = 'FOCUS';
                STATE.focusTarget = target;
            } else {
                STATE.mode = m;
                STATE.focusTarget = null;
            }
            syncModeButtons();
        });
    });

    // 主题圆点切换
    document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-theme-btn') === CONFIG.themeKey);
        btn.addEventListener('click', () => {
            const key = btn.getAttribute('data-theme-btn');
            callbacks.onThemeChange?.(key);
            document.querySelectorAll('[data-theme-btn]').forEach((b) => {
                b.classList.toggle('active', b.getAttribute('data-theme-btn') === key);
            });
        });
    });

    document.getElementById('music-btn').addEventListener('click', () => {
        toggleMusic();
        updateMusicBtnUI();
    });

    document.getElementById('letter-btn').addEventListener('click', () => {
        letterModalEl.hidden = false;
    });

    document.getElementById('help-btn').addEventListener('click', () => {
        onboardingEl.hidden = false;
    });

    document.getElementById('save-btn')?.addEventListener('click', onSave);

    syncModeButtons();
}

export function syncModeButtons() {
    document.querySelectorAll('[data-mode-btn]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-mode-btn') === STATE.mode);
    });
    const poetry = MODE_POETRY[STATE.mode] || MODE_POETRY.TREE;
    if (poetryEnEl) poetryEnEl.textContent = poetry.en;
    if (poetryZhEl) poetryZhEl.textContent = poetry.zh;
}

function updateMusicBtnUI() {
    const btn = document.getElementById('music-btn');
    if (!btn) return;
    const on = isMusicPlaying();
    btn.textContent = on ? '🎵 音乐开启' : '🔇 音乐静音';
    btn.classList.toggle('active', on);
}

/* ---------- 导出海报图 ---------- */

async function onSave(e) {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '生成中…';

    try {
        const res = await saveImage();
        if (res === 'modal') {
            btn.textContent = '✅ 已生成';
        } else if (res) {
            btn.textContent = '✅ 已保存';
        } else {
            btn.textContent = '保存失败';
        }
    } catch (err) {
        console.error('[tree] 保存图片失败', err);
        btn.textContent = '保存失败';
    }

    setTimeout(() => {
        btn.textContent = label;
        btn.disabled = false;
    }, 1600);
}

/* ---------- 快捷键（拍视频按 H 一键清屏） ---------- */

function onKeyDown(e) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isDemoMode()) return;

    if (e.key === 'Escape') {
        if (onboardingEl) onboardingEl.hidden = true;
        if (letterModalEl) letterModalEl.hidden = true;
        if (posterModalEl) posterModalEl.hidden = true;
        return;
    }

    if (e.code === 'Space' && !STATE.unwrapped) {
        e.preventDefault();
        triggerUnwrap();
        return;
    }

    switch (e.key.toLowerCase()) {
        case 'r':
            // 3 秒倒计时自动拆信封 -> 真摄像头隔空手势控制（零鼠标）
            startHandsFreeTake(false);
            break;
        case 'p':
            // 3 秒倒计时 -> 12 秒全自动爆款剧本卡点（暗光零失误演戏模式）
            startHandsFreeTake(true);
            break;
        case 'h':
            document.body.classList.toggle('ui-hidden-all');
            break;
        case 'c':
            document.body.classList.toggle('webcam-hidden');
            break;
        case 'd':
            document.body.classList.toggle('debug-visible');
            break;
        case 't':
            STATE.mode = 'TREE';
            STATE.focusTarget = null;
            syncModeButtons();
            break;
        case 's':
            STATE.mode = 'SCATTER';
            STATE.focusTarget = null;
            syncModeButtons();
            break;
        case 'f': {
            if (!hasGiftPhotos()) return;
            const target = pickNextPhotoMesh();
            if (!target) {
                setStatus('📸 正在加载专属合照，请稍候片刻…');
                return;
            }
            STATE.mode = 'FOCUS';
            STATE.focusTarget = target;
            syncModeButtons();
            break;
        }
        case '1':
            callbacks.onThemeChange?.('gold');
            break;
        case '2':
            callbacks.onThemeChange?.('rose');
            break;
        case '3':
            callbacks.onThemeChange?.('ice');
            break;
    }
}

export function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
}

export function setDebug(text) {
    if (debugEl) debugEl.textContent = text;
}

export function hideLoader() {
    const loader = document.getElementById('loader');
    if (!loader) return;
    loader.style.opacity = '0';
    setTimeout(() => loader.remove(), 700);
}
