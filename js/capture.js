/**
 * 导出带专属收礼人署名与祝福落款的高清分享海报图：
 * - 移动端 / 微信内：弹窗展示高清图片，支持长按直接保存相册或转发；
 * - 桌面端：一键下载到本地 .png 文件。
 */
import { composer, renderer } from './scene.js';
import { CUSTOM, getActiveTheme } from './config.js';

const MAX_EXPORT_EDGE = 2048;
// 手机端限制导出边长：部分 WebView 画布内存有限，过大时 toDataURL 会静默失败
const MOBILE_EXPORT_EDGE = 1400;

export async function saveImage() {
    const gl = renderer?.domElement;
    if (!gl || !gl.width || !gl.height) return false;

    // 同一同步帧内重绘后立刻截取 WebGL 绘制缓冲
    composer.render();

    const mobile = isMobileOrWeChat();
    const maxEdge = mobile ? MOBILE_EXPORT_EDGE : MAX_EXPORT_EDGE;
    const maxSrc = Math.max(gl.width, gl.height);
    const ratio = maxSrc > maxEdge ? maxEdge / maxSrc : 1;
    const outW = Math.max(1, Math.round(gl.width * ratio));
    const outH = Math.max(1, Math.round(gl.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    try {
        ctx.drawImage(gl, 0, 0, outW, outH);
    } catch {
        // 极少数 WebView 不能从 WebGL 画布二次绘制，直接导出原始画面兜底
        const direct = encodeCanvasDataUrl(gl, true);
        return direct && showPosterModal(direct) ? 'modal' : false;
    }
    drawCustomPosterOverlay(ctx, outW, outH);

    if (mobile) {
        // 海报优先 JPEG：dataURL 体积约为 PNG 的 1/5，微信长按保存最稳
        let dataUrl = encodeCanvasDataUrl(canvas, true);
        if (!dataUrl) dataUrl = await encodeCanvasBlobDataUrl(canvas);
        if (!dataUrl) return false;
        return showPosterModal(dataUrl) ? 'modal' : false;
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `christmas-for-${CUSTOM.to || 'you'}-${stamp}.png`;

    if (blob) {
        const url = URL.createObjectURL(blob);
        clickDownload(url, filename);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        return 'download';
    }

    const fallbackUrl = encodeCanvasDataUrl(canvas, false);
    if (fallbackUrl) {
        clickDownload(fallbackUrl, filename);
        return 'download';
    }

    const modalUrl = encodeCanvasDataUrl(canvas, true);
    return modalUrl && showPosterModal(modalUrl) ? 'modal' : false;
}

function encodeCanvasDataUrl(canvas, preferJpeg) {
    const attempts = preferJpeg
        ? [['image/jpeg', 0.92], ['image/png', null]]
        : [['image/png', null], ['image/jpeg', 0.92]];
    for (const [type, quality] of attempts) {
        try {
            const url = quality ? canvas.toDataURL(type, quality) : canvas.toDataURL(type);
            if (url && url.startsWith('data:image/') && url.length > 256) return url;
        } catch {
            // 编码异常时继续尝试下一种格式
        }
    }
    return '';
}

function encodeCanvasBlobDataUrl(canvas) {
    return new Promise((resolve) => {
        try {
            canvas.toBlob((blob) => {
                if (!blob) return resolve('');
                const reader = new FileReader();
                reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
                reader.onerror = () => resolve('');
                reader.readAsDataURL(blob);
            }, 'image/jpeg', 0.92);
        } catch {
            resolve('');
        }
    });
}

function showPosterModal(dataUrl) {
    const modal = document.getElementById('poster-modal');
    const img = document.getElementById('poster-img');
    if (!modal || !img) return false;
    img.src = dataUrl;
    modal.hidden = false;
    return true;
}

function clickDownload(url, filename) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    return true;
}

function isMobileOrWeChat() {
    if (new URLSearchParams(location.search).get('poster') === 'modal') return true;
    const ua = navigator.userAgent;
    return (
        /Android|iPhone|iPad|iPod|MicroMessenger/i.test(ua) ||
        (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
    );
}

function drawCustomPosterOverlay(ctx, width, height) {
    const theme = getActiveTheme();
    const minSide = Math.min(width, height);
    const titleSize = Math.max(24, Math.round(minSide * 0.068));
    const subSize = Math.max(14, Math.round(minSide * 0.032));
    const topY = Math.round(height * 0.065);

    ctx.textAlign = 'center';
    ctx.shadowColor = theme.cssGlow;
    ctx.shadowBlur = Math.round(minSide * 0.035);

    ctx.font = `400 ${titleSize}px Georgia, "Times New Roman", serif`;
    const gradient = ctx.createLinearGradient(0, topY, 0, topY + titleSize);
    gradient.addColorStop(0, theme.titleGradTop);
    gradient.addColorStop(1, theme.titleGradBottom);
    ctx.fillStyle = gradient;
    ctx.fillText(CUSTOM.title || 'Merry Christmas', width / 2, topY + titleSize);

    ctx.shadowBlur = Math.round(minSide * 0.015);
    ctx.font = `400 ${subSize}px "Microsoft YaHei", "PingFang SC", serif`;
    ctx.fillStyle = theme.cssAccent;
    ctx.fillText(
        `To: ${CUSTOM.to}  ·  From: ${CUSTOM.from}`,
        width / 2,
        topY + titleSize + Math.round(subSize * 1.55)
    );

    ctx.shadowBlur = 0;
    const footSize = Math.max(11, Math.round(minSide * 0.018));
    ctx.font = `italic ${footSize}px Georgia, serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.textAlign = width < height ? 'center' : 'right';
    const footX = width < height ? width / 2 : width - Math.round(minSide * 0.032);
    ctx.fillText('2026 Christmas Starlight Edition', footX, height - Math.round(minSide * 0.028));
}
