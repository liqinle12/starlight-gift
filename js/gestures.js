/**
 * 离线 MediaPipe 手势识别：
 * 1. 信封开场页后台静默预热手势运行时、WASM 与模型，把等待时间藏在拆信封之前；
 * 2. 点击拆信封第 0ms 同步调 getUserMedia 秒弹微信/手机摄像头授权框；
 * 3. WASM 与模型并行下载 + 断流自动重试 3 次 + 彻底超时后显示可点击重试胶囊（绝不凭空消失）。
 */
import { CONFIG, STATE, hasGiftPhotos } from './config.js';
import { pickNextPhotoMesh } from './photos.js';
import { setStatus, setDebug, syncModeButtons } from './ui.js';

const WASM_PATH = './vendor/mediapipe/wasm';
const WASM_SIMD_JS = `${WASM_PATH}/vision_wasm_internal.js`;
const WASM_SIMD_BIN = `${WASM_PATH}/vision_wasm_internal.wasm`;
const WASM_NOSIMD_JS = `${WASM_PATH}/vision_wasm_nosimd_internal.js`;
const WASM_NOSIMD_BIN = `${WASM_PATH}/vision_wasm_nosimd_internal.wasm`;
const MODEL_PATH = './vendor/models/hand_landmarker.task';

const CACHE_NAME = 'starlight-gesture-v1';
const WASM_SIZE = 8689767;
const MODEL_SIZE = 7819105;
const TOTAL_BYTES = WASM_SIZE + MODEL_SIZE;

function getStaticGuideText() {
    return hasGiftPhotos()
        ? '✊ 握拳聚树  ·  🖐️ 张掌散星  ·  🤏 捏合抽照片'
        : '✊ 握拳聚树  ·  🖐️ 张掌散星';
}
const ERROR_LIMIT = 30;
const RETRY_DELAYS = [600, 1200, 2000];

let handLandmarker = null;
let video = null;
let lastVideoTime = -1;
let consecutiveErrors = 0;
let initStarted = false;
let predictLoopStarted = false;

let enginePromise = null;
let photosReadyPromise = null;
let wasmLoaded = 0;
let modelLoaded = 0;
let lastPct = 0;
let statusListener = null;

export function setPhotosReadyPromise(promise) {
    photosReadyPromise = promise || null;
}

function notifyProgress(text) {
    statusListener?.(text);
}

function updateCombinedProgress() {
    const sum = wasmLoaded + modelLoaded;
    const pct = Math.min(99, Math.max(lastPct, Math.round((sum / TOTAL_BYTES) * 100)));
    lastPct = pct;
    notifyProgress(`✨ 正在唤醒隔空手势 ${pct}%…`);
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchStreamOnce(url, expectedSize, onChunkLoaded, returnBytes, timeoutMs = 0) {
    const controller = timeoutMs > 0 ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let res;
    try {
        res = await fetch(url, {
            cache: 'force-cache',
            ...(controller ? { signal: controller.signal } : {}),
        });
    } finally {
        if (timer) clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const total =
        Number(res.headers.get('x-raw-size')) ||
        expectedSize ||
        Number(res.headers.get('content-length'));

    if (!res.body) {
        const buf = await res.arrayBuffer();
        onChunkLoaded?.(buf.byteLength || total);
        return returnBytes ? new Uint8Array(buf) : null;
    }

    const reader = res.body.getReader();
    const chunks = returnBytes ? [] : null;
    let loaded = 0;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (returnBytes) chunks.push(value);
        loaded += value.byteLength;
        onChunkLoaded?.(Math.min(loaded, total));
    }

    onChunkLoaded?.(total);
    if (!returnBytes) return null;

    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
    }
    return merged;
}

async function fetchWithRetry(
    url,
    { expectedSize, onChunkLoaded, returnBytes = false, retries = 3, timeoutMs = 0 } = {}
) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await fetchStreamOnce(url, expectedSize, onChunkLoaded, returnBytes, timeoutMs);
        } catch (err) {
            lastErr = err;
            onChunkLoaded?.(0);
            if (attempt < retries) {
                await sleep(RETRY_DELAYS[attempt] || 2000);
            }
        }
    }
    throw lastErr;
}

async function importVisionWithRetry(retries = 3) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await import('@mediapipe/tasks-vision');
        } catch (err) {
            lastErr = err;
            if (attempt < retries) {
                await sleep(RETRY_DELAYS[attempt] || 2000);
            }
        }
    }
    throw lastErr;
}

async function fetchCachedFromMirrors(
    cacheKey,
    urls,
    { expectedSize, contentType = 'application/octet-stream', onChunkLoaded } = {}
) {
    try {
        if ('caches' in window) {
            const cache = await caches.open(CACHE_NAME);
            const hit = await cache.match(cacheKey);
            if (hit && hit.ok) {
                const bytes = new Uint8Array(await hit.arrayBuffer());
                if (bytes.byteLength > 0) {
                    onChunkLoaded?.(expectedSize || bytes.byteLength);
                    return bytes;
                }
            }
        }
    } catch {
        // 隐私模式或不支持 Cache Storage 时自动降级普通请求
    }

    let bytes = null;
    let lastErr = null;
    for (let i = 0; i < urls.length; i++) {
        const isLast = i === urls.length - 1;
        try {
            bytes = await fetchWithRetry(urls[i], {
                expectedSize,
                onChunkLoaded,
                returnBytes: true,
                retries: isLast ? 3 : 1,
                timeoutMs: isLast ? 0 : 6000,
            });
            break;
        } catch (err) {
            lastErr = err;
            onChunkLoaded?.(0);
        }
    }
    if (!bytes) throw lastErr || new Error(`Failed to fetch ${cacheKey}`);

    try {
        if ('caches' in window && bytes.byteLength > 0) {
            const cache = await caches.open(CACHE_NAME);
            cache
                .put(
                    cacheKey,
                    new Response(bytes.slice(), {
                        headers: {
                            'Content-Type': contentType,
                            'Cache-Control': 'public, max-age=604800',
                        },
                    })
                )
                .catch(() => {});
        }
    } catch {
        // 写入缓存失败不影响主流程
    }

    return bytes;
}

/**
 * 静默预热手势运行时、WASM 与模型：
 * 1. 先等待客户照片就绪（最多等 4 秒），绝不抢占照片首屏带宽；
 * 2. WASM 优先从国内淘宝 NPM 镜像节点直出，超时自动回退 Fastly / 本域，免挤香港出口；
 * 3. 命中 Cache Storage 秒出，未命中仅下载单份匹配 WASM + 模型并转为 Blob URL，彻底消灭重复下载。
 */
export function preloadGestureEngine() {
    if (!navigator.mediaDevices?.getUserMedia) return Promise.resolve(null);
    if (handLandmarker) return Promise.resolve(handLandmarker);
    if (enginePromise) return enginePromise;

    wasmLoaded = 0;
    modelLoaded = 0;
    lastPct = 0;

    enginePromise = (async () => {
        try {
            if (photosReadyPromise) {
                await Promise.race([photosReadyPromise.catch(() => {}), sleep(4000)]);
            }

            const { FilesetResolver, HandLandmarker } = await importVisionWithRetry(3);
            const simd = await FilesetResolver.isSimdSupported().catch(() => true);
            const wasmName = simd ? 'vision_wasm_internal' : 'vision_wasm_nosimd_internal';
            const wasmJsUrl = simd ? WASM_SIMD_JS : WASM_NOSIMD_JS;
            const localWasmBin = simd ? WASM_SIMD_BIN : WASM_NOSIMD_BIN;

            const wasmMirrors = [
                `https://registry.npmmirror.com/@mediapipe/tasks-vision/0.10.3/files/wasm/${wasmName}.wasm`,
                `https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm/${wasmName}.wasm`,
                localWasmBin,
            ];

            const [wasmBytes, modelBuffer] = await Promise.all([
                fetchCachedFromMirrors(localWasmBin, wasmMirrors, {
                    expectedSize: WASM_SIZE,
                    contentType: 'application/wasm',
                    onChunkLoaded: (n) => {
                        wasmLoaded = n;
                        updateCombinedProgress();
                    },
                }),
                fetchCachedFromMirrors(MODEL_PATH, [MODEL_PATH], {
                    expectedSize: MODEL_SIZE,
                    contentType: 'application/octet-stream',
                    onChunkLoaded: (n) => {
                        modelLoaded = n;
                        updateCombinedProgress();
                    },
                }),
            ]);

            notifyProgress('✨ 正在启动星河手势感应…');
            const wasmBlobUrl = URL.createObjectURL(
                new Blob([wasmBytes], { type: 'application/wasm' })
            );

            try {
                const vision = {
                    wasmLoaderPath: wasmJsUrl,
                    wasmBinaryPath: wasmBlobUrl,
                };
                try {
                    handLandmarker = await HandLandmarker.createFromOptions(vision, {
                        baseOptions: { modelAssetBuffer: modelBuffer.slice(), delegate: 'GPU' },
                        runningMode: 'VIDEO',
                        numHands: 1,
                    });
                } catch {
                    handLandmarker = await HandLandmarker.createFromOptions(vision, {
                        baseOptions: { modelAssetBuffer: modelBuffer.slice(), delegate: 'CPU' },
                        runningMode: 'VIDEO',
                        numHands: 1,
                    });
                }
            } finally {
                URL.revokeObjectURL(wasmBlobUrl);
            }

            return handLandmarker;
        } catch (err) {
            enginePromise = null;
            throw err;
        }
    })();

    return enginePromise;
}

function attachEngineToVideo(hud) {
    statusListener = (text) => setStatus(text);
    if (hud) {
        hud.hidden = false;
        hud.classList.remove('retryable');
    }

    if (handLandmarker) {
        statusListener = null;
        setStatus(getStaticGuideText());
        startPredictLoop();
        return;
    }

    setStatus(lastPct > 0 ? `✨ 正在唤醒隔空手势 ${lastPct}%…` : '✨ 正在唤醒隔空手势 0%…');

    preloadGestureEngine()
        .then(() => {
            statusListener = null;
            if (hud) hud.classList.remove('retryable');
            setStatus(getStaticGuideText());
            startPredictLoop();
        })
        .catch((err) => {
            statusListener = null;
            console.warn('[tree] 手势模型重试后仍加载超时', err);
            if (hud) {
                hud.hidden = false;
                hud.classList.add('retryable');
                setStatus('⚠️ 手势加载超时 · 点此重试');
                hud.addEventListener(
                    'click',
                    () => {
                        attachEngineToVideo(hud);
                    },
                    { once: true }
                );
            }
        });
}

function startPredictLoop() {
    if (predictLoopStarted || !video) return;
    if (video.readyState >= 2) {
        predictLoopStarted = true;
        predictWebcam();
    } else {
        video.addEventListener(
            'loadeddata',
            () => {
                if (!predictLoopStarted) {
                    predictLoopStarted = true;
                    predictWebcam();
                }
            },
            { once: true }
        );
    }
}

/**
 * 必须在用户点击拆信封按钮的【同步调用栈】内立即调用，
 * 避免跨异步延迟丢失 iOS / 微信 WKWebView 的 User Activation 授权令牌！
 */
export function initGestures() {
    if (initStarted) return;
    initStarted = true;

    video = document.getElementById('webcam');
    const hud = document.getElementById('gesture-hud');

    if (!navigator.mediaDevices?.getUserMedia) {
        disableWebcamUI('当前环境不支持摄像头 · 请用下方按钮控树');
        return;
    }

    // 第 1 步（0ms 同步发起）：立即请求前置摄像头权限（后台无感隐形，不露素颜）
    navigator.mediaDevices
        .getUserMedia({
            audio: false,
            video: {
                facingMode: 'user',
                width: { ideal: 480 },
                height: { ideal: 360 },
            },
        })
        .then(async (stream) => {
            video.srcObject = stream;
            await video.play().catch(() => {});
            attachEngineToVideo(hud);
        })
        .catch((err) => {
            console.warn('[tree] 摄像头未授权或不可用', err);
            disableWebcamUI('未开启摄像头 · 下方按钮可直接控树');
        });
}

function showWeChatBrowserTipIfNeeded() {
    if (!/MicroMessenger/i.test(navigator.userAgent)) return;
    const tip = document.getElementById('wx-tip');
    const closeBtn = document.getElementById('wx-tip-close');
    if (!tip) return;
    tip.hidden = false;
    closeBtn?.addEventListener('click', () => {
        tip.hidden = true;
    }, { once: true });
}

function disableWebcamUI(message) {
    const hud = document.getElementById('gesture-hud');
    if (hud) hud.hidden = true;
    setStatus(message);
    showWeChatBrowserTipIfNeeded();
}

function predictWebcam() {
    requestAnimationFrame(predictWebcam);

    if (!STATE.unwrapped) return;
    if (!handLandmarker || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;

    try {
        processGestures(handLandmarker.detectForVideo(video, performance.now()));
    } catch (err) {
        if (++consecutiveErrors === ERROR_LIMIT) {
            console.warn(`[tree] 手势识别连续 ${ERROR_LIMIT} 帧出错，已降级`, err);
            const hud = document.getElementById('gesture-hud');
            if (hud) hud.hidden = true;
        }
        return;
    }

    consecutiveErrors = 0;
}

let candidateGesture = null;
let candidateFrames = 0;
let activeGesture = null;

function dist2D(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function dist3D(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

function evalFinger(lm, mcpIdx, pipIdx, tipIdx) {
    const wrist = lm[0];
    const mcp = lm[mcpIdx];
    const pip = lm[pipIdx];
    const tip = lm[tipIdx];

    const v1x = pip.x - mcp.x, v1y = pip.y - mcp.y, v1z = (pip.z || 0) - (mcp.z || 0);
    const v2x = tip.x - pip.x, v2y = tip.y - pip.y, v2z = (tip.z || 0) - (pip.z || 0);
    const len1 = Math.hypot(v1x, v1y, v1z) || 1e-5;
    const len2 = Math.hypot(v2x, v2y, v2z) || 1e-5;
    const cos = (v1x * v2x + v1y * v2y + v1z * v2z) / (len1 * len2);

    const tipW = dist3D(tip, wrist);
    const pipW = dist3D(pip, wrist) || 1e-5;
    const ratio = tipW / pipW;

    return {
        extended: cos > 0.62 && ratio > 1.08,
        curled: cos < 0.42 || ratio < 1.03,
    };
}

function classifyHandGesture(lm, handSize) {
    const idx = evalFinger(lm, 5, 6, 8);
    const mid = evalFinger(lm, 9, 10, 12);
    const ring = evalFinger(lm, 13, 14, 16);
    const pinky = evalFinger(lm, 17, 18, 20);

    const thumbTipToIdxTip = dist2D(lm[4], lm[8]);
    const thumbTipToIdxPip = dist2D(lm[4], lm[6]);
    const pinchRatio = thumbTipToIdxTip / handSize;

    const extCount =
        Number(idx.extended) + Number(mid.extended) + Number(ring.extended) + Number(pinky.extended);
    const curlCount =
        Number(idx.curled) + Number(mid.curled) + Number(ring.curled) + Number(pinky.curled);

    let raw = null;
    if (
        pinchRatio < CONFIG.gestures.pinchRatio &&
        thumbTipToIdxTip < thumbTipToIdxPip * 0.92 &&
        curlCount < 4
    ) {
        raw = 'PINCH';
    } else if (curlCount === 4) {
        raw = 'FIST';
    } else if (idx.extended && mid.extended && extCount >= 3 && pinchRatio > 0.44) {
        raw = 'OPEN';
    }

    return { raw, pinchRatio, extCount, curlCount };
}

function resetHandTracking() {
    STATE.hand.detected = false;
    candidateGesture = null;
    candidateFrames = 0;
    activeGesture = null;
}

function processGestures(result) {
    if (!result.landmarks?.length) {
        resetHandTracking();
        setDebug('');
        return;
    }

    const lm = result.landmarks[0];
    const handSize = dist2D(lm[9], lm[0]);
    if (handSize < CONFIG.gestures.minHandSize) {
        resetHandTracking();
        return;
    }

    STATE.hand.detected = true;

    const { raw, pinchRatio, extCount, curlCount } = classifyHandGesture(lm, handSize);
    setDebug(`ext:${extCount} curl:${curlCount} pinch:${pinchRatio.toFixed(2)} raw:${raw || '-'}`);

    if (raw && raw === candidateGesture) {
        candidateFrames++;
    } else {
        candidateGesture = raw;
        candidateFrames = raw ? 1 : 0;
    }

    if (!raw || candidateFrames < CONFIG.gestures.debounceFrames) return;

    const prevGesture = activeGesture;
    activeGesture = raw;

    if (raw === 'FIST') {
        STATE.mode = 'TREE';
        STATE.focusTarget = null;
    } else if (raw === 'OPEN') {
        STATE.mode = 'SCATTER';
        STATE.focusTarget = null;
    } else if (raw === 'PINCH' && prevGesture !== 'PINCH') {
        if (!hasGiftPhotos()) return;
        const target = pickNextPhotoMesh();
        if (!target) {
            setStatus('📸 正在加载专属合照，请稍候片刻…');
            return;
        }
        STATE.mode = 'FOCUS';
        STATE.focusTarget = target;
    }

    syncModeButtons();
}
