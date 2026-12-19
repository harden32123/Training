// 离线 Web Audio API 运动倒计时提示音引擎（无需任何外部音频文件）

let audioCtx = null;

function ensureContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) audioCtx = new AC();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio() {
  ensureContext();
}

function playTone({ freq = 880, duration = 0.12, type = 'sine', volume = 0.5, startOffset = 0 }) {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.01, volume), now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

// 最后 3, 2, 1 秒短促倒计时提示音
export function playCountdownTick(volume = 0.65, vibrate = true) {
  playTone({ freq: 740, duration: 0.09, type: 'triangle', volume: volume * 0.65 });
  if (vibrate && navigator.vibrate) {
    try { navigator.vibrate(45); } catch {}
  }
}

// 休息结束：清脆双音上升蜂鸣 + 震动
export function playRestComplete(volume = 0.65, vibrate = true) {
  playTone({ freq: 880, duration: 0.14, type: 'sine', volume: volume * 0.8, startOffset: 0 });
  playTone({ freq: 1174.66, duration: 0.16, type: 'sine', volume: volume * 0.9, startOffset: 0.16 });
  playTone({ freq: 1396.91, duration: 0.28, type: 'triangle', volume: volume * 0.7, startOffset: 0.34 });
  if (vibrate && navigator.vibrate) {
    try { navigator.vibrate([120, 70, 180]); } catch {}
  }
}

// 完成一组的小反馈音
export function playCheckSound(volume = 0.5) {
  playTone({ freq: 620, duration: 0.06, type: 'sine', volume: volume * 0.35 });
}
