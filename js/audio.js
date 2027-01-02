// 离线 Web Audio API 运动倒计时引擎：高响度穿透力 + 多音效可选 + 语音喊话 TTS + 自定义音频 + 强震动

let audioCtx = null;
let compressor = null;
let cachedCustomUrl = null;
let cachedCustomDataUrl = null;

function ensureContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) {
    audioCtx = new AC();
    // 动态压缩器：把峰值响度压实拉高，手机小喇叭在健身房也能穿透噪音，同时不爆音
    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, audioCtx.currentTime);
    compressor.knee.setValueAtTime(12, audioCtx.currentTime);
    compressor.ratio.setValueAtTime(8, audioCtx.currentTime);
    compressor.attack.setValueAtTime(0.003, audioCtx.currentTime);
    compressor.release.setValueAtTime(0.18, audioCtx.currentTime);
    compressor.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio() {
  ensureContext();
}

function getGainNode(ctx, vol) {
  const g = ctx.createGain();
  g.connect(compressor || ctx.destination);
  return { node: g, level: Math.max(0.05, Math.min(2.0, Number(vol) || 1.0)) };
}

function playTone({ freq = 880, freqEnd = null, duration = 0.16, type = 'triangle', volume = 1.0, startOffset = 0 }) {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const { node: gain, level } = getGainNode(ctx, volume);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(level, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  osc.start(now);
  osc.stop(now + duration + 0.03);
}

// 强力震动：优先调用 Capacitor 原生 Haptics，其次浏览器 navigator.vibrate 三连长震
export async function triggerStrongVibrate(pattern = [280, 100, 280, 100, 420]) {
  let nativeDone = false;
  try {
    const cap = window.Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      const Haptics = cap.Plugins?.Haptics;
      if (Haptics && typeof Haptics.vibrate === 'function') {
        nativeDone = true;
        if (Array.isArray(pattern) && pattern.length > 1) {
          for (let i = 0; i < pattern.length; i += 2) {
            const dur = Math.max(50, Number(pattern[i]) || 250);
            const pause = Number(pattern[i + 1]) || 0;
            Haptics.vibrate({ duration: dur }).catch(() => {});
            if (pause > 0 && i + 2 < pattern.length) {
              await new Promise(r => setTimeout(r, dur + pause));
            }
          }
        } else {
          await Haptics.vibrate({ duration: Number(pattern) || 350 });
        }
      }
    }
  } catch {}
  if (!nativeDone && navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch {}
  }
}

// 音效预设库
export const SOUND_PRESETS = [
  { id: 'siren', name: '🏋️ 健身房爆鸣三连（超响）' },
  { id: 'bell', name: '🔔 拳击开赛铃（穿透强）' },
  { id: 'whistle', name: '📣 教练高频哨音' },
  { id: 'voice', name: '🗣️ 语音喊话（可自定义台词）' },
  { id: 'custom', name: '🎵 自定义上传音频（MP3/WAV/M4A）' }
];

// 3, 2, 1 短促倒计时提示音
export function playCountdownTick(volume = 1.0, vibrate = true, remainSec = null, soundType = 'siren') {
  if (soundType === 'voice' && remainSec && 'speechSynthesis' in window) {
    try {
      const ut = new SpeechSynthesisUtterance(String(remainSec));
      ut.lang = 'zh-CN';
      ut.rate = 1.2;
      ut.volume = Math.min(1, volume);
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(ut);
    } catch {}
  } else {
    // 叠加双振荡器提升小喇叭穿透力
    playTone({ freq: 880, duration: 0.11, type: 'square', volume: volume * 0.48 });
    playTone({ freq: 1320, duration: 0.11, type: 'triangle', volume: volume * 0.55 });
  }
  if (vibrate) {
    triggerStrongVibrate([90]);
  }
}

// 休息结束提示音（按所选预设播放）
export async function playRestComplete({
  volume = 1.2,
  vibrate = true,
  soundType = 'siren',
  voiceText = '时间到！别歇了，起来干下一组！',
  customAudioDataUrl = null
} = {}) {
  if (vibrate) {
    triggerStrongVibrate([320, 110, 320, 110, 480]);
  }

  if (soundType === 'custom' && customAudioDataUrl) {
    try {
      if (cachedCustomDataUrl !== customAudioDataUrl) {
        cachedCustomDataUrl = customAudioDataUrl;
        cachedCustomUrl = customAudioDataUrl;
      }
      const audio = new Audio(cachedCustomUrl);
      audio.volume = Math.min(1, Math.max(0.2, volume));
      await audio.play();
      return;
    } catch (e) {
      console.warn('Custom audio failed, falling back to siren:', e);
    }
  }

  if (soundType === 'voice' && 'speechSynthesis' in window) {
    try {
      // 先来一声短哨提示注意，再大声喊话
      playTone({ freq: 1046, duration: 0.12, type: 'triangle', volume: volume * 0.6 });
      const ut = new SpeechSynthesisUtterance(voiceText || '时间到！起来干下一组！');
      ut.lang = 'zh-CN';
      ut.rate = 1.08;
      ut.pitch = 1.05;
      ut.volume = 1.0;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(ut);
      return;
    } catch {}
  }

  if (soundType === 'bell') {
    // 拳击开赛铃（金属泛音叮叮叮！）
    [0, 0.24, 0.48].forEach(off => {
      playTone({ freq: 1180, duration: 0.45, type: 'triangle', volume: volume * 0.9, startOffset: off });
      playTone({ freq: 2360, duration: 0.35, type: 'sine', volume: volume * 0.55, startOffset: off });
      playTone({ freq: 3140, duration: 0.22, type: 'sine', volume: volume * 0.35, startOffset: off });
    });
    return;
  }

  if (soundType === 'whistle') {
    // 教练高频哨音
    playTone({ freq: 2450, freqEnd: 2700, duration: 0.28, type: 'sawtooth', volume: volume * 0.65, startOffset: 0 });
    playTone({ freq: 2650, freqEnd: 2950, duration: 0.42, type: 'triangle', volume: volume * 0.85, startOffset: 0.34 });
    return;
  }

  // 默认 siren：健身房爆鸣三连（高响度多谐波上升警报）
  [0, 0.22, 0.46].forEach((off, idx) => {
    const f = [880, 1174.66, 1567.98][idx];
    playTone({ freq: f, duration: 0.19, type: 'sawtooth', volume: volume * 0.62, startOffset: off });
    playTone({ freq: f * 1.5, duration: 0.22, type: 'square', volume: volume * 0.42, startOffset: off });
  });
}

// 完成一组的小反馈音
export function playCheckSound(volume = 0.8, vibrate = false) {
  playTone({ freq: 720, duration: 0.07, type: 'triangle', volume: volume * 0.4 });
  if (vibrate) triggerStrongVibrate([45]);
}
