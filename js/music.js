/**
 * 纯前端零体积圣诞八音盒合成器（Web Audio API + 空间立体声混响）。
 * 100% 免版权、离线秒响，内置《We Wish You a Merry Christmas》与《Silent Night 平安夜》。
 */

const NOTE_FREQ = {
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392.00, A4: 440.00, Bb4: 466.16, B4: 493.88,
    C5: 523.25, Cs5: 554.37, D5: 587.33, E5: 659.25, F5: 698.46, Fs5: 739.99, G5: 783.99, A5: 880.00, Bb5: 932.33, B5: 987.77,
    C6: 1046.50, D6: 1174.66, E6: 1318.51, G6: 1567.98,
};

// [音符, 拍数, 伴奏低音(可选)]
const SONGS = {
    wish: {
        bpm: 126,
        notes: [
            ['D5', 1, 'G4'], ['G5', 1], ['G5', 0.5], ['A5', 0.5], ['G5', 0.5], ['Fs5', 0.5],
            ['E5', 1, 'C4'], ['E5', 1], ['E5', 1, 'E4'],
            ['A5', 1, 'F4'], ['A5', 0.5], ['B5', 0.5], ['A5', 0.5], ['G5', 0.5],
            ['Fs5', 1, 'D4'], ['D5', 1], ['D5', 1],
            ['B5', 1, 'G4'], ['B5', 0.5], ['C6', 0.5], ['B5', 0.5], ['A5', 0.5],
            ['G5', 1, 'E4'], ['E5', 1], ['D5', 0.5], ['D5', 0.5],
            ['E5', 1, 'C4'], ['A5', 1, 'D4'], ['Fs5', 1],
            ['G5', 2.5, 'G4'], [null, 0.5],
        ],
    },
    silent: {
        bpm: 88,
        notes: [
            ['G5', 1.5, 'C4'], ['A5', 0.5], ['G5', 1, 'E4'], ['E5', 2.5, 'C4'], [null, 0.5],
            ['G5', 1.5, 'C4'], ['A5', 0.5], ['G5', 1, 'E4'], ['E5', 2.5, 'C4'], [null, 0.5],
            ['D6', 2, 'G4'], ['D6', 1, 'B4'], ['B5', 2.5, 'G4'], [null, 0.5],
            ['C6', 2, 'C4'], ['C6', 1, 'E4'], ['G5', 2.5, 'C4'], [null, 0.5],
            ['A5', 2, 'F4'], ['A5', 1], ['C6', 1.5, 'A4'], ['B5', 0.5], ['A5', 1, 'F4'],
            ['G5', 1.5, 'C4'], ['A5', 0.5], ['G5', 1, 'E4'], ['E5', 2.5, 'C4'], [null, 0.5],
            ['D6', 2, 'G4'], ['D6', 1], ['F5', 1.5, 'B4'], ['D5', 0.5], ['B4', 1],
            ['C5', 2.5, 'C4'], ['E5', 2.5, 'G4'], [null, 1.0],
        ],
    },
};

let ctx = null;
let masterGain = null;
let playing = false;
let currentSongKey = 'wish';
let stepIndex = 0;
let nextNoteTime = 0;
let schedulerId = null;
let mediaKeepAliveEl = null;

/**
 * 突破 iOS 物理静音拨片限制：
 * 1) iOS 17+ 原生支持 navigator.audioSession.type = 'playback'；
 * 2) 兼容旧版 iOS / 微信 WKWebView：播放一段极短无声 WAV <audio>，将系统音频会话从“铃声”切到“媒体”。
 */
function unlockMobileMediaChannel() {
    try {
        if (navigator.audioSession) {
            navigator.audioSession.type = 'playback';
        }
    } catch {
        // 忽略部分内核只读异常
    }

    if (!mediaKeepAliveEl) {
        const sampleRate = 8000;
        const numSamples = 2000; // 0.25s 无声 PCM
        const buffer = new ArrayBuffer(44 + numSamples * 2);
        const view = new DataView(buffer);
        const writeStr = (off, str) => {
            for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
        };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + numSamples * 2, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, numSamples * 2, true);

        const blob = new Blob([buffer], { type: 'audio/wav' });
        mediaKeepAliveEl = document.createElement('audio');
        mediaKeepAliveEl.src = URL.createObjectURL(blob);
        mediaKeepAliveEl.loop = true;
        mediaKeepAliveEl.setAttribute('playsinline', '');
        mediaKeepAliveEl.setAttribute('webkit-playsinline', '');
        mediaKeepAliveEl.volume = 0.01;
    }

    mediaKeepAliveEl.play().catch(() => {});
}

function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.42;

    // 构造梦幻空灵混响脉冲
    const convolver = ctx.createConvolver();
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * 2.2);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        for (let i = 0; i < length; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.8);
        }
    }
    convolver.buffer = impulse;

    const dry = ctx.createGain();
    const wet = ctx.createGain();
    dry.gain.value = 0.72;
    wet.gain.value = 0.38;

    masterGain.connect(dry);
    masterGain.connect(convolver);
    convolver.connect(wet);
    dry.connect(ctx.destination);
    wet.connect(ctx.destination);

    return ctx;
}

/** 模拟瑞士机械八音盒音齿拨动（基音 + 晶莹泛音 + 瞬态敲击） */
function triggerTine(freq, time, velocity = 0.24, duration = 1.6) {
    if (!ctx || !freq) return;

    // 主基音
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, time);

    gain1.gain.setValueAtTime(0.0001, time);
    gain1.gain.linearRampToValueAtTime(velocity, time + 0.008);
    gain1.gain.exponentialRampToValueAtTime(0.0008, time + duration);

    osc1.connect(gain1);
    gain1.connect(masterGain);
    osc1.start(time);
    osc1.stop(time + duration + 0.05);

    // 金属泛音闪烁
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 3.0, time);

    gain2.gain.setValueAtTime(0.0001, time);
    gain2.gain.linearRampToValueAtTime(velocity * 0.18, time + 0.004);
    gain2.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);

    osc2.connect(gain2);
    gain2.connect(masterGain);
    osc2.start(time);
    osc2.stop(time + 0.26);
}

/** 拆开礼盒瞬间的星尘仙女棒滑音音效 */
export function playUnwrapChime() {
    unlockMobileMediaChannel();
    const audio = ensureContext();
    if (!audio) return;
    if (audio.state === 'suspended') audio.resume();

    const sparkle = ['C5', 'E5', 'G5', 'B5', 'C6', 'E6', 'G6'];
    const now = audio.currentTime + 0.02;
    sparkle.forEach((n, idx) => {
        triggerTine(NOTE_FREQ[n], now + idx * 0.065, 0.2, 1.4);
    });
}

function scheduleLoop() {
    if (!playing || !ctx) return;

    const song = SONGS[currentSongKey] || SONGS.wish;
    const secPerBeat = 60 / song.bpm;

    while (nextNoteTime < ctx.currentTime + 0.25) {
        const [melody, beats, bass] = song.notes[stepIndex];
        if (melody && NOTE_FREQ[melody]) {
            triggerTine(NOTE_FREQ[melody], nextNoteTime, 0.24, Math.max(1.3, beats * secPerBeat * 1.6));
        }
        if (bass && NOTE_FREQ[bass]) {
            triggerTine(NOTE_FREQ[bass], nextNoteTime + 0.015, 0.12, 2.0);
        }
        nextNoteTime += beats * secPerBeat;
        stepIndex = (stepIndex + 1) % song.notes.length;
    }

    schedulerId = setTimeout(scheduleLoop, 80);
}

export function startMusic(songKey) {
    if (songKey && SONGS[songKey]) currentSongKey = songKey;
    unlockMobileMediaChannel();
    const audio = ensureContext();
    if (!audio) return false;
    if (audio.state === 'suspended') audio.resume();

    if (playing) return true;
    playing = true;
    stepIndex = 0;
    nextNoteTime = audio.currentTime + 0.45;
    scheduleLoop();
    return true;
}

export function stopMusic() {
    playing = false;
    if (schedulerId) {
        clearTimeout(schedulerId);
        schedulerId = null;
    }
    if (mediaKeepAliveEl) {
        mediaKeepAliveEl.pause();
    }
}

export function toggleMusic() {
    if (playing) {
        stopMusic();
        return false;
    }
    return startMusic();
}

export function switchSong(songKey) {
    if (!SONGS[songKey]) return;
    currentSongKey = songKey;
    stepIndex = 0;
    if (ctx && playing) {
        nextNoteTime = ctx.currentTime + 0.08;
    }
}

export function isMusicPlaying() {
    return playing;
}
