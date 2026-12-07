import * as THREE from 'three';

export function damp(k, dt) {
    return 1 - Math.exp(-k * dt);
}

/** 生成拐杖糖红白斜条纹高清贴图 */
export function createCaneTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f8f5f0';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#a31224';
    ctx.beginPath();
    for (let i = -256; i < 512; i += 64) {
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 64, 256);
        ctx.lineTo(i + 32, 256);
        ctx.lineTo(i - 32, 0);
    }
    ctx.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(3, 3);
    texture.anisotropy = 8;
    return texture;
}

/** 生成软边发光高清雪花贴图 */
export function createSnowflakeTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');

    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.45, 'rgba(255,255,255,0.65)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);

    return new THREE.CanvasTexture(canvas);
}

const SCENES = [
    {
        top: '#1b1035', mid: '#4b2354', bot: '#d97b93',
        caption: 'First Snow With You · 初雪约定',
        date: '2026.12.24',
        motif: 'couple_snow',
    },
    {
        top: '#071a2c', mid: '#123e59', bot: '#56b4d3',
        caption: 'Under The Aurora · 极光之下',
        date: '2026.12.25',
        motif: 'aurora',
    },
    {
        top: '#240b15', mid: '#631d33', bot: '#e89f71',
        caption: 'Warm Mulled Wine · 微醺冬夜',
        date: 'Winter Memory',
        motif: 'lanterns',
    },
    {
        top: '#0c142c', mid: '#25366b', bot: '#9882ac',
        caption: 'Midnight Ferris Wheel · 摩天轮顶',
        date: 'Wish Upon A Star',
        motif: 'wheel',
    },
    {
        top: '#12221c', mid: '#1f4738', bot: '#d4af37',
        caption: 'Starlight Wishes · 岁岁常相见',
        date: 'Merry Christmas',
        motif: 'fireworks',
    },
    {
        top: '#211126', mid: '#5c2a4d', bot: '#f6b8c6',
        caption: 'Every Season Is You · 四季予你',
        date: 'Forever & Always',
        motif: 'moon',
    },
];

/**
 * 离线生成高颜值浪漫插画风拍立得照片卡（无需外网图床，秒开且出片极美）
 */
export function createRomanticPolaroidTexture(index) {
    const W = 600;
    const H = 680;
    const SCALE = 2; // 原生 1200x1360 超清矢量光栅化
    const pad = 34;
    const box = W - pad * 2;
    const item = SCENES[index % SCENES.length];

    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);

    // 柔和奶油质感拍立得相纸（避免触发高光过曝）
    ctx.fillStyle = '#f8f4ec';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.beginPath();
    ctx.rect(pad, pad, box, box);
    ctx.clip();

    // 渐变天空
    const sky = ctx.createLinearGradient(0, pad, 0, pad + box);
    sky.addColorStop(0, item.top);
    sky.addColorStop(0.58, item.mid);
    sky.addColorStop(1, item.bot);
    ctx.fillStyle = sky;
    ctx.fillRect(pad, pad, box, box);

    // 梦幻散景光斑 Bokeh + 繁星
    for (let i = 0; i < 48; i++) {
        const sx = pad + ((i * 137.5) % box);
        const sy = pad + ((i * 89.3) % (box * 0.72));
        const sr = (i % 3 === 0) ? 2.2 : 1.2;
        ctx.fillStyle = `rgba(255, 250, 235, ${0.35 + (i % 5) * 0.12})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
    }
    for (let i = 0; i < 14; i++) {
        const bx = pad + ((i * 97 + index * 53) % box);
        const by = pad + box * 0.25 + ((i * 67) % (box * 0.6));
        const br = 14 + (i % 4) * 11;
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, 'rgba(255, 235, 195, 0.28)');
        g.addColorStop(1, 'rgba(255, 235, 195, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
    }

    drawMotif(ctx, item.motif, pad, box);

    // 底部远山雪坡剪影与温暖剪影人物
    ctx.fillStyle = 'rgba(10, 12, 24, 0.78)';
    ctx.beginPath();
    ctx.moveTo(pad, pad + box);
    ctx.quadraticCurveTo(pad + box * 0.3, pad + box * 0.82, pad + box * 0.62, pad + box * 0.89);
    ctx.quadraticCurveTo(pad + box * 0.85, pad + box * 0.83, pad + box, pad + box * 0.88);
    ctx.lineTo(pad + box, pad + box);
    ctx.closePath();
    ctx.fill();

    // 双人牵手仰望剪影 + 小爱心微光
    const cx = pad + box * 0.5;
    const baseY = pad + box * 0.88;
    ctx.fillStyle = '#090b16';
    // 左人
    ctx.beginPath();
    ctx.arc(cx - 18, baseY - 46, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 30, baseY + 6);
    ctx.quadraticCurveTo(cx - 26, baseY - 34, cx - 18, baseY - 35);
    ctx.quadraticCurveTo(cx - 8, baseY - 34, cx - 5, baseY + 6);
    ctx.fill();
    // 右人
    ctx.beginPath();
    ctx.arc(cx + 16, baseY - 40, 8.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 3, baseY + 6);
    ctx.quadraticCurveTo(cx + 8, baseY - 30, cx + 16, baseY - 30);
    ctx.quadraticCurveTo(cx + 25, baseY - 28, cx + 29, baseY + 6);
    ctx.fill();

    ctx.restore();

    // 相纸内金线描边
    ctx.strokeStyle = 'rgba(190, 155, 90, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, pad, box, box);

    // 底部拍立得文字与日期
    ctx.fillStyle = '#4a3b2c';
    ctx.font = 'italic 22px Georgia, "Times New Roman", "Microsoft YaHei", serif';
    ctx.textAlign = 'center';
    ctx.fillText(item.caption, W / 2, H - 56);

    ctx.fillStyle = '#9c866d';
    ctx.font = '15px Georgia, serif';
    ctx.fillText(item.date, W / 2, H - 28);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function drawMotif(ctx, motif, pad, box) {
    const midX = pad + box * 0.5;
    if (motif === 'moon' || motif === 'couple_snow') {
        // 弯月光晕
        const mx = pad + box * 0.72;
        const my = pad + box * 0.25;
        const glow = ctx.createRadialGradient(mx, my, 8, mx, my, 85);
        glow.addColorStop(0, 'rgba(255, 246, 214, 0.65)');
        glow.addColorStop(1, 'rgba(255, 246, 214, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(mx, my, 85, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff7dc';
        ctx.beginPath();
        ctx.arc(mx, my, 32, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = motif === 'moon' ? '#381934' : '#2f1942';
        ctx.beginPath();
        ctx.arc(mx - 11, my - 8, 28, 0, Math.PI * 2);
        ctx.fill();
    } else if (motif === 'aurora') {
        for (let band = 0; band < 3; band++) {
            const grad = ctx.createLinearGradient(pad, pad + 60, pad + box, pad + 260);
            grad.addColorStop(0, 'rgba(80, 255, 190, 0)');
            grad.addColorStop(0.5, band === 1 ? 'rgba(165, 130, 255, 0.38)' : 'rgba(95, 245, 200, 0.42)');
            grad.addColorStop(1, 'rgba(80, 255, 190, 0)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = 38;
            ctx.beginPath();
            ctx.moveTo(pad - 20, pad + 180 + band * 36);
            ctx.bezierCurveTo(pad + 160, pad + 60 + band * 30, pad + 340, pad + 250 - band * 20, pad + box + 20, pad + 110 + band * 35);
            ctx.stroke();
        }
    } else if (motif === 'wheel') {
        const wy = pad + box * 0.48;
        const r = 115;
        ctx.strokeStyle = 'rgba(255, 224, 178, 0.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(midX, wy, r, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 12; i++) {
            const a = (i * Math.PI) / 6;
            const gx = midX + Math.cos(a) * r;
            const gy = wy + Math.sin(a) * r;
            ctx.beginPath();
            ctx.moveTo(midX, wy);
            ctx.lineTo(gx, gy);
            ctx.stroke();
            ctx.fillStyle = '#ffe599';
            ctx.beginPath();
            ctx.arc(gx, gy, 5, 0, Math.PI * 2);
            ctx.fill();
        }
    } else if (motif === 'fireworks') {
        const bursts = [
            { x: pad + box * 0.32, y: pad + box * 0.32, r: 72, c: 'rgba(255, 220, 130, 0.8)' },
            { x: pad + box * 0.68, y: pad + box * 0.26, r: 58, c: 'rgba(255, 170, 200, 0.8)' },
        ];
        bursts.forEach((b) => {
            ctx.strokeStyle = b.c;
            ctx.lineWidth = 2.2;
            for (let i = 0; i < 18; i++) {
                const a = (i * Math.PI * 2) / 18;
                ctx.beginPath();
                ctx.moveTo(b.x + Math.cos(a) * 10, b.y + Math.sin(a) * 10);
                ctx.lineTo(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r);
                ctx.stroke();
            }
        });
    } else if (motif === 'lanterns') {
        for (let i = 0; i < 9; i++) {
            const lx = pad + 60 + ((i * 53) % (box - 120));
            const ly = pad + 80 + ((i * 41) % 220);
            const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, 32);
            g.addColorStop(0, 'rgba(255, 220, 140, 0.95)');
            g.addColorStop(1, 'rgba(255, 160, 80, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(lx, ly, 32, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffdf9e';
            ctx.fillRect(lx - 6, ly - 8, 12, 16);
        }
    }
}
