/**
 * 全局配置、三款发光粒子圣诞树风格（与配色主题一一绑定）与定制参数系统。
 * 主题 key 保持 gold / rose / ice 不变，兼容已经发出去的客户链接。
 */

export const THEMES = {
    gold: {
        key: 'gold',
        label: '香槟暖金',
        swatch: '#ffd966',
        bg: 0x050d1a,
        fog: 0x050d1a,
        primary: 0xffd966,          // 拍立得金框
        // —— 粒子树配色 ——
        treeInner: 0xff9a2e,        // 树心暖光
        treeOuter: 0xffe2b0,        // 枝条主体
        treeTip: 0xfff8ec,          // 枝尖霜白
        garland: 0xffcf6b,          // 垂坠光链
        ground: 0xffd58a,           // 地面星尘
        starColor: 0xffe3a0,
        starHalo: 0xffd9a0,
        starPoints: 8,
        garlandOn: 1,
        garlandRed: 0xc0392b,
        ornament: 0xb3121f,
        ornamentEmissive: 0x330005,
        innerLight: 0xffaa00,
        spotMain: 0xffcc66,
        spotBack: 0x5588ff,
        cssAccent: '#e6c15a',
        cssGlow: 'rgba(252, 238, 167, 0.55)',
        cssBgRadial: 'radial-gradient(circle at center, #0f2027 0%, #091524 60%, #050d1a 100%)',
        titleGradTop: '#ffffff',
        titleGradBottom: '#eebb66',
    },
    rose: {
        key: 'rose',
        label: '樱粉香槟',
        swatch: '#ffacc7',
        bg: 0x120614,
        fog: 0x120614,
        primary: 0xffc7b0,          // 玫瑰金相框
        treeInner: 0xffb08a,
        treeOuter: 0xff9ec4,
        treeTip: 0xffeef5,
        garland: 0xfff1e6,          // 珍珠光链
        ground: 0xffadd0,
        starColor: 0xffc3a6,
        starHalo: 0xffd9c0,
        starPoints: 8,
        garlandOn: 1,
        garlandRed: 0xd9466f,
        ornament: 0xd94a6a,
        ornamentEmissive: 0x3a0410,
        innerLight: 0xff6fa5,
        spotMain: 0xffb3cc,
        spotBack: 0x9966ff,
        cssAccent: '#ffacc7',
        cssGlow: 'rgba(255, 182, 205, 0.6)',
        cssBgRadial: 'radial-gradient(circle at center, #2b112c 0%, #1a091e 60%, #100512 100%)',
        titleGradTop: '#ffffff',
        titleGradBottom: '#ff9ebb',
    },
    ice: {
        key: 'ice',
        label: '经典圣诞',
        swatch: '#cfe6ff',
        bg: 0x040b18,
        fog: 0x040b18,
        primary: 0xe8eef8,          // 月光银白相框
        treeInner: 0x6ea8e0,        // 树心冷蓝，暖色只留给灯串
        treeOuter: 0x86c2ff,        // 冰蓝枝条（对齐参考图）
        treeTip: 0xffffff,
        garland: 0xffc978,          // 暖金灯串
        garlandRed: 0xe11d34,       // 穿插的红色灯珠
        ground: 0xa9cdff,
        starColor: 0xffffff,
        starHalo: 0xbfe0ff,         // 顶部星芒的冰蓝大光晕
        starPoints: 4,              // 四芒星芒
        garlandOn: 1,
        ornament: 0x7e0612,         // 深红玻璃球挂饰（少量点缀）
        ornamentEmissive: 0x140003,
        innerLight: 0xffb060,
        spotMain: 0xcfe6ff,
        spotBack: 0x6688ff,
        cssAccent: '#dce8ff',
        cssGlow: 'rgba(207, 230, 255, 0.55)',
        cssBgRadial: 'radial-gradient(circle at center, #0b1d33 0%, #071326 60%, #040b18 100%)',
        titleGradTop: '#ffffff',
        titleGradBottom: '#a9cdff',
    },
};
const params = new URLSearchParams(location.search);
const initialThemeKey = 'ice';   // 默认：经典初雪圣诞树（防 URL 参数篡改，客户主题仅由服务端下发）

export const CUSTOM = {
    giftId: null,
    to: '馨馨',
    from: '尘尘',
    title: 'Merry Christmas',
    msg: '你看，这棵由三千颗星尘汇聚的圣诞树，握拳为你盛开，挥手化作星海。愿岁岁年年，万喜万般宜，圣诞快乐，不止今夜。',
    song: 'wish',
    photos: [],
    skipIntro: params.get('intro') === '0',
};

/** 首页（无 giftId）保留默认浪漫示例卡；客户定制链接（有 giftId）仅在上传了照片时开启照片功能 */
export function hasGiftPhotos() {
    return !CUSTOM.giftId || (Array.isArray(CUSTOM.photos) && CUSTOM.photos.length > 0);
}

export function applyGiftPayload(data) {
    if (!data || typeof data !== 'object') return;
    CUSTOM.giftId = data.id || null;
    if (typeof data.to === 'string' && data.to) CUSTOM.to = data.to.slice(0, 24);
    if (typeof data.from === 'string' && data.from) CUSTOM.from = data.from.slice(0, 28);
    if (typeof data.title === 'string' && data.title) CUSTOM.title = data.title.slice(0, 36);
    if (typeof data.msg === 'string' && data.msg) CUSTOM.msg = data.msg.slice(0, 200);
    if (data.song === 'silent' || data.song === 'wish') CUSTOM.song = data.song;
    if (Array.isArray(data.photos)) CUSTOM.photos = data.photos;

    if (data.theme && Object.prototype.hasOwnProperty.call(THEMES, data.theme)) {
        CONFIG.themeKey = data.theme;
        CONFIG.colors.bg = THEMES[data.theme].bg;
        CONFIG.colors.fog = THEMES[data.theme].fog;
        CONFIG.colors.champagneGold = THEMES[data.theme].primary;
    }
}

export const CONFIG = {
    themeKey: initialThemeKey,
    colors: {
        bg: THEMES[initialThemeKey].bg,
        fog: THEMES[initialThemeKey].fog,
        champagneGold: THEMES[initialThemeKey].primary,
    },

    quality: {
        high:   { treePoints: 22000, snowCount: 1800, pixelRatio: 2.5 },
        medium: { treePoints: 15000, snowCount: 1200, pixelRatio: 2.0 },
        low:    { treePoints: 9000,  snowCount: 750,  pixelRatio: 1.5 },
    },

    particles: {
        treeHeight: 22,
        treeRadius: 10.5,
    },

    render: {},

    camera: {
        z: 50,
        minDistance: 15,
        maxDistance: 120,
    },

    photos: {
        maxCount: 120,
        loops: 3,
        placeholderCount: 6,
    },

    preload: {
        manifest: './images/manifest.json',
        fallbackImages: [],
    },

    gestures: {
        pinchRatio: 0.34,
        minHandSize: 0.025,
        debounceFrames: 4,
    },
};

/** 运行时状态，模块之间共享读写。 */
export const STATE = {
    mode: 'SCATTER',               // 开场默认星云散开态，拆礼盒瞬间聚合成树！
    focusTarget: null,
    hand: { detected: false, x: 0, y: 0 },
    rotation: { x: 0, y: 0 },
    userControllingCamera: false,
    unwrapped: false,
};

export function getActiveTheme() {
    return THEMES[CONFIG.themeKey] || THEMES.ice;
}

export function applyCSSTheme(theme) {
    const root = document.documentElement;
    root.style.setProperty('--accent', theme.cssAccent);
    root.style.setProperty('--glow', theme.cssGlow);
    root.style.setProperty('--bg-radial', theme.cssBgRadial);
    root.style.setProperty('--title-top', theme.titleGradTop);
    root.style.setProperty('--title-bottom', theme.titleGradBottom);
}

export function applyQuality() {
    const forced = new URLSearchParams(location.search).get('quality');
    const valid = forced !== null && Object.prototype.hasOwnProperty.call(CONFIG.quality, forced);
    const tier = valid ? forced : detectTier();

    const { treePoints, snowCount, pixelRatio } = CONFIG.quality[tier];
    Object.assign(CONFIG.particles, { treePoints, snowCount });
    Object.assign(CONFIG.render, { pixelRatio });
    CONFIG.activeQuality = tier;

    return tier;
}

function detectTier() {
    const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
    const cores = navigator.hardwareConcurrency || 6;
    const mem = navigator.deviceMemory || 6;

    if (cores <= 2 || mem <= 2) return 'low';
    if (isTouch) return cores >= 8 && mem >= 8 ? 'high' : 'medium';
    return cores <= 4 ? 'medium' : 'high';
}

/* ===== 静态部署：读取页面内注入的 __DEPLOY_CONFIG__，无需后端 API ===== */
(function () {
  const d = window.__DEPLOY_CONFIG__;
  if (!d || typeof d !== 'object') return;
  applyGiftPayload({
    id: 'static',
    to: d.to, from: d.from, title: d.title, msg: d.msg,
    song: d.song, theme: d.theme,
    photos: (Array.isArray(d.photos) ? d.photos : []).map(function (item) {
      return typeof item === 'string' ? { url: item, caption: d.caption || 'Merry Christmas · 2026' } : item;
    }),
  });
  CUSTOM.giftId = 'static';
})();
