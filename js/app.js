import {
  DEFAULT_PROFILE,
  PERIOD_PHASES,
  WEEKLY_TEMPLATE,
  EXTRA_SPORT_PRESETS,
  QUICK_FOOD_LIBRARY,
  getPhaseForWeek,
  getSuggestedWeight,
  buildWeekSchedulePreview,
  resolveEnvForDate,
  getCycleWeekForDate,
  getTodayStr,
  addDays,
  getWeekdayMon1,
  formatShortDate,
  estimate1RM,
  calcMetabolism
} from './data.js';
import {
  loadState,
  saveState,
  createInitialState,
  getSavedApiKey,
  setSavedApiKey,
  saveCustomSound,
  getCustomSound,
  deleteCustomSound,
  listPhotos,
  addPhoto,
  deletePhoto,
  compressImageFile,
  buildBackupJSONString,
  exportJSON,
  exportWorkoutsCSV
} from './storage.js';
import {
  FATIGUE_OPTIONS,
  TIME_OPTIONS,
  recommendTodayLocal,
  requestDeepSeekPlan,
  requestDeepSeekModifyWorkout,
  requestDeepSeekAnalyzeTraining
} from './ai.js';
import {
  SOUND_PRESETS,
  unlockAudio,
  playCountdownTick,
  playRestComplete,
  playCheckSound
} from './audio.js';
import { renderLineChartSVG, renderBarChartSVG } from './charts.js';

// 全局应用状态
let state = loadState();
let currentTab = 'today';
let selectedDayOfWeek = getWeekdayMon1(getTodayStr());
let photos = [];
let customSoundDataUrl = null;
let photoCompareMode = 'slider'; // 'slider' | 'sbs'
let photoAngleFilter = 'all';
let compareLeftId = null;
let compareRightId = null;
let sliderPct = 50;

// 周期预览状态
let previewWeekNum = null;
let previewEnvOverride = null; // null | 'gym' | 'home'

// 智能编排状态快检
let smartFatigue = ['fresh'];
let smartTimeBudget = '90';
let smartHasSportToday = false;
let smartUserNote = '';
let smartRecommendation = null;
let smartLoading = false;
let smartError = '';
let smartTweakText = '';
let smartTweaking = false;

// AI 训练复盘分析状态
let analysisLoading = false;
let analysisError = '';
let analysisQuestion = '';
let activeReportId = null;

// 悬浮倒计时器状态（基于绝对时间戳 endTime，熄屏/切后台/重开仍精准倒计时）
const timer = {
  totalSec: 90,
  remainSec: 90,
  endTime: null,
  lastTickPlayed: null,
  running: false,
  intervalId: null,
  visible: false
};

// 工具函数
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, ms = 2200) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), ms);
}

function persist(silent = false) {
  const ok = saveState(state);
  if (!ok && !silent) {
    showToast('⚠️ 本地存储写入失败（空间可能已满或处于无痕模式）', 3600);
  }
  return ok;
}

// 主题切换（深色运动风 / 浅色极简风 / 跟随系统）
function resolveEffectiveTheme(mode) {
  const m = mode || state.profile.settings.theme || 'dark';
  if (m === 'system') {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return m === 'light' ? 'light' : 'dark';
}

function applyTheme(mode) {
  const eff = resolveEffectiveTheme(mode);
  document.documentElement.setAttribute('data-theme', eff);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', eff === 'light' ? '#F3F6FA' : '#0B0E14');
  const sun = $('#theme-icon-sun');
  const moon = $('#theme-icon-moon');
  if (sun && moon) {
    // 深色时显示太阳图标（点击切浅色），浅色时显示月亮图标（点击切深色）
    sun.style.display = eff === 'dark' ? 'block' : 'none';
    moon.style.display = eff === 'light' ? 'block' : 'none';
  }
}

function toggleThemeQuick() {
  const curEff = resolveEffectiveTheme();
  const next = curEff === 'dark' ? 'light' : 'dark';
  state.profile.settings.theme = next;
  persist();
  applyTheme(next);
  showToast(next === 'light' ? '已切换为浅色界面' : '已切换为深色运动风');
}

// 取得当前生效环境与周期信息
function getTodayContext() {
  const today = getTodayStr();
  const cycle = getCycleWeekForDate(today, state.profile);
  const phase = getPhaseForWeek(cycle.week);
  const envInfo = resolveEnvForDate(today, state.profile);
  return { today, cycle, phase, envInfo };
}

function getLatestWeight() {
  const list = [...state.bodyMetrics].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return list.length ? Number(list[list.length - 1].weightKg) : state.profile.currentWeightKg;
}

// 判断近期（今天或昨天）是否有高强度球类/跑步
function getRecentExtraSportAlert() {
  const today = getTodayStr();
  const yesterday = addDays(today, -1);
  const recent = state.extraSports.filter(s => (s.date === today || s.date === yesterday) && s.lowerImpact && s.minutes >= 45);
  if (!recent.length) return null;
  const last = recent[recent.length - 1];
  return last;
}

function getTodayExtraKcal() {
  const today = getTodayStr();
  return state.extraSports
    .filter(s => s.date === today)
    .reduce((sum, s) => sum + (Number(s.estKcal) || 0), 0);
}

// 计算本周已完成训练数（按 planStartDate 所在周）
function getCurrentWeekStats() {
  const today = getTodayStr();
  const dow = getWeekdayMon1(today);
  const weekStart = addDays(today, -(dow - 1));
  const weekEnd = addDays(weekStart, 6);
  const wkWorkouts = state.workouts.filter(w => w.date >= weekStart && w.date <= weekEnd);
  const wkSports = state.extraSports.filter(s => s.date >= weekStart && s.date <= weekEnd);
  const doneDays = new Set(wkWorkouts.map(w => getWeekdayMon1(w.date)));
  const totalVol = wkWorkouts.reduce((s, w) => s + (Number(w.totalVolume) || 0), 0);
  return { weekStart, weekEnd, wkWorkouts, wkSports, doneDays, totalVol };
}

// 判断草稿是否已被修改、采纳AI/智能方案或勾选过完成组（用于防止误覆盖）
function hasDraftProgress(d) {
  if (!d) return false;
  if (d.isCustom || d.edited) return true;
  if (d.note && d.note.trim()) return true;
  return (d.exercises || []).some(ex => (ex.sets || []).some(s => s.done));
}

function getDraftKey(dayOfWeek, env) {
  return `${env}_d${dayOfWeek}`;
}

function syncDraftToStore(d) {
  if (!d) return;
  if (!state.draftsByKey || typeof state.draftsByKey !== 'object') state.draftsByKey = {};
  const key = getDraftKey(d.dayOfWeek, d.env);
  state.draftsByKey[key] = d;
  state.activeDraft = d;
  persist();
}

function countDraftSets(d) {
  let done = 0;
  let total = 0;
  for (const ex of (d?.exercises || [])) {
    for (const s of (ex.sets || [])) {
      total += 1;
      if (s.done) done += 1;
    }
  }
  return { done, total };
}

// 合并 AI 修改后的动作列表到当前草稿，保留未改动动作的已完成组数与已填重量
function mergeModifiedExercisesIntoDraft(oldDraft, modResult) {
  const oldById = new Map((oldDraft.exercises || []).map(ex => [ex.id, ex]));
  const merged = modResult.exercises.map(ex => {
    const prev = oldById.get(ex.id);
    const setCount = Math.max(1, Math.min(8, Number(ex.sets) || 3));
    const sets = Array.from({ length: setCount }, (_, i) => {
      const prevSet = prev && prev.sets && prev.sets[i];
      if (prevSet && prevSet.done) {
        return { ...prevSet };
      }
      return {
        weight: ex.weight !== '' && ex.weight !== undefined ? ex.weight : (prevSet?.weight ?? ''),
        reps: ex.reps || prevSet?.reps || '10',
        rpe: ex.rpe || prevSet?.rpe || '8',
        done: false
      };
    });
    return {
      id: ex.id,
      category: ex.category || 'accessory',
      name: ex.name,
      equip: ex.equip,
      cue: ex.cue,
      restSec: ex.restSec,
      fixedNote: ex.fixedNote || '',
      sets
    };
  });
  oldDraft.title = modResult.title;
  oldDraft.subtitle = modResult.subtitle;
  oldDraft.estMinutes = modResult.estMinutes;
  oldDraft.exercises = merged;
  oldDraft.isCustom = true;
  oldDraft.edited = true;
  return oldDraft;
}

// 生成或获取某天的训练草稿（按「场地+星期」持久化，绝不因切后台/换日/刷新丢失进度或修改）
function ensureWorkoutDraft(dayOfWeek, env, weekNum) {
  const tpl = WEEKLY_TEMPLATE.find(d => d.dayOfWeek === dayOfWeek) || WEEKLY_TEMPLATE[0];
  const today = getTodayStr();
  if (!state.draftsByKey || typeof state.draftsByKey !== 'object') state.draftsByKey = {};

  // 1. 优先复用 activeDraft（若匹配当前选中的星期，哪怕跨午夜或已修改/已采纳AI）
  if (state.activeDraft && state.activeDraft.dayOfWeek === dayOfWeek && state.activeDraft.env === env) {
    state.draftsByKey[getDraftKey(dayOfWeek, env)] = state.activeDraft;
    return state.activeDraft;
  }

  // 2. 其次查找 draftsByKey 中已保存的该星期草稿
  const key = getDraftKey(dayOfWeek, env);
  const stored = state.draftsByKey[key];
  if (stored && (hasDraftProgress(stored) || stored.date === today)) {
    state.activeDraft = stored;
    persist();
    return stored;
  }

  // 3. 否则从模板生成新草稿
  const phase = getPhaseForWeek(weekNum);
  const exercises = tpl.exercises.map(ex => {
    const spec = ex[env];
    let setCount = ex.sets;
    if (phase.volumeMultiplier < 0.8 && setCount >= 3) setCount -= 1;
    const suggested = getSuggestedWeight(spec, state.profile, weekNum);
    const lastWeight = findLastLoggedWeight(ex.id, env);
    const initWeight = (env === 'home' && spec.homeWeight !== undefined)
      ? spec.homeWeight
      : (suggested ?? lastWeight ?? '');
    const initReps = (env === 'home' && spec.homeReps) ? spec.homeReps : ex.reps;
    const sets = Array.from({ length: setCount }, () => ({
      weight: initWeight,
      reps: initReps,
      rpe: ex.rpe,
      done: false
    }));
    return {
      id: ex.id,
      category: ex.category,
      name: spec.name,
      equip: spec.equip,
      cue: spec.cue,
      restSec: ex.restSec,
      fixedNote: spec.fixedNote || '',
      sets
    };
  });

  const fresh = {
    date: today,
    dayOfWeek,
    week: weekNum,
    phaseId: phase.id,
    env,
    code: tpl.code,
    title: tpl.title,
    subtitle: tpl.subtitle,
    estMinutes: tpl.estMinutes,
    startedAt: Date.now(),
    note: '',
    isCustom: false,
    edited: false,
    exercises
  };
  state.draftsByKey[key] = fresh;
  state.activeDraft = fresh;
  persist();
  return fresh;
}

function findLastLoggedWeight(exId, env) {
  for (let i = state.workouts.length - 1; i >= 0; i--) {
    const w = state.workouts[i];
    if (w.env !== env) continue;
    const found = (w.exercises || []).find(e => e.id === exId);
    if (found && found.sets && found.sets.length) {
      const doneSet = found.sets.find(s => s.done && Number(s.weight) > 0);
      if (doneSet) return Number(doneSet.weight);
    }
  }
  return null;
}

// ==========================================
// 悬浮音频倒计时器（基于绝对时间戳 endTime，熄屏/切后台/重开不丢秒）
// ==========================================
const REST_NOTIF_ID = 9001;
let wakeLockSentinel = null;
let nativeChannelReady = false;

function getNativeLocalNotifications() {
  try {
    const cap = window.Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      return cap.Plugins?.LocalNotifications || null;
    }
  } catch {}
  return null;
}

async function ensureNativeNotifChannel() {
  const LN = getNativeLocalNotifications();
  if (!LN || nativeChannelReady) return LN;
  try {
    const perm = await LN.checkPermissions();
    if (perm.display !== 'granted') {
      await LN.requestPermissions();
    }
    await LN.createChannel({
      id: 'apex_rest_timer_v2',
      name: '休息倒计时强提醒',
      description: '组间休息结束时锁屏/后台响铃与强震动提醒',
      importance: 5,
      visibility: 1,
      vibration: true
    });
    nativeChannelReady = true;
  } catch (e) {
    console.warn('LocalNotifications setup skipped:', e);
  }
  return LN;
}

async function scheduleNativeRestAlarm(endTimeMs) {
  const LN = await ensureNativeNotifChannel();
  if (!LN || !endTimeMs || endTimeMs <= Date.now() + 1000) return;
  try {
    await LN.cancel({ notifications: [{ id: REST_NOTIF_ID }] });
    await LN.schedule({
      notifications: [
        {
          id: REST_NOTIF_ID,
          title: '休息结束！',
          body: state.profile.settings.voiceText || '回到动作，开始下一组训练 💪',
          channelId: 'apex_rest_timer_v2',
          schedule: { at: new Date(endTimeMs), allowWhileIdle: true },
          autoCancel: true
        }
      ]
    });
  } catch (e) {
    console.warn('scheduleNativeRestAlarm failed:', e);
  }
}

async function cancelNativeRestAlarm() {
  const LN = getNativeLocalNotifications();
  if (!LN) return;
  try {
    await LN.cancel({ notifications: [{ id: REST_NOTIF_ID }] });
  } catch {}
}

// 网页/PWA 模式下倒计时运行期间自动保持屏幕常亮（防止放地上熄屏漏听）
async function requestScreenWakeLock() {
  if (getNativeLocalNotifications()) return; // 原生 App 已有系统锁屏闹钟，无需强制常亮
  try {
    if ('wakeLock' in navigator && !wakeLockSentinel && document.visibilityState === 'visible') {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
    }
  } catch {}
}

function releaseScreenWakeLock() {
  try {
    if (wakeLockSentinel) {
      wakeLockSentinel.release().catch(() => {});
      wakeLockSentinel = null;
    }
  } catch {}
}

function formatMMSS(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function saveTimerState() {
  state.activeTimer = timer.visible ? {
    totalSec: timer.totalSec,
    remainSec: timer.remainSec,
    endTime: timer.running ? timer.endTime : null,
    running: timer.running,
    visible: timer.visible
  } : null;
  persist();
}

function ensureTimerLoop() {
  if (timer.intervalId) return;
  timer.intervalId = setInterval(() => {
    syncTimerFromClock(true);
  }, 400);
}

function clearTimerLoop() {
  if (timer.intervalId) {
    clearInterval(timer.intervalId);
    timer.intervalId = null;
  }
}

function syncTimerFromClock(allowSound = true) {
  if (!timer.visible || !timer.running || !timer.endTime) {
    renderTimerBar();
    return;
  }
  const remain = Math.ceil((timer.endTime - Date.now()) / 1000);
  if (remain > 0) {
    timer.remainSec = remain;
    requestScreenWakeLock();
    if (allowSound && remain <= 3 && timer.lastTickPlayed !== remain && state.profile.settings.soundEnabled) {
      timer.lastTickPlayed = remain;
      playCountdownTick(
        state.profile.settings.soundVolume ?? 1.2,
        state.profile.settings.vibrateEnabled,
        remain,
        state.profile.settings.soundType || 'siren'
      );
    }
    renderTimerBar();
  } else {
    timer.remainSec = 0;
    timer.running = false;
    timer.endTime = null;
    timer.lastTickPlayed = null;
    clearTimerLoop();
    cancelNativeRestAlarm();
    releaseScreenWakeLock();
    saveTimerState();
    renderTimerBar();
    if (allowSound && (state.profile.settings.soundEnabled || state.profile.settings.vibrateEnabled)) {
      playRestComplete({
        volume: state.profile.settings.soundEnabled ? (state.profile.settings.soundVolume ?? 1.2) : 0,
        vibrate: state.profile.settings.vibrateEnabled,
        soundType: state.profile.settings.soundType || 'siren',
        voiceText: state.profile.settings.voiceText || '时间到！别歇了，起来干下一组！',
        customAudioDataUrl
      });
    }
    showToast('休息结束，开始下一组！', 2800);
  }
}

function restoreTimerFromState() {
  const saved = state.activeTimer;
  if (!saved || !saved.visible) return;
  timer.totalSec = Number(saved.totalSec) || 90;
  timer.visible = true;
  if (saved.running && saved.endTime) {
    timer.endTime = Number(saved.endTime);
    timer.running = true;
    syncTimerFromClock(false);
    if (timer.running) ensureTimerLoop();
  } else {
    timer.remainSec = Math.max(0, Number(saved.remainSec) || 0);
    timer.running = false;
    timer.endTime = null;
    renderTimerBar();
  }
}

function renderTimerBar() {
  const bar = $('#timer-bar');
  if (!bar) return;
  if (!timer.visible) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  $('#timer-display').textContent = formatMMSS(timer.remainSec);
  const pct = timer.totalSec > 0 ? Math.max(0, Math.min(100, (timer.remainSec / timer.totalSec) * 100)) : 0;
  $('#timer-progress-fill').style.width = `${pct}%`;
  $('#btn-timer-toggle').textContent = timer.running ? '暂停' : (timer.remainSec <= 0 ? '重计' : '继续');
}

function startTimer(seconds) {
  unlockAudio();
  const dur = Math.max(5, Number(seconds) || state.profile.settings.defaultRestSec || 90);
  clearTimerLoop();
  timer.totalSec = dur;
  timer.remainSec = dur;
  timer.endTime = Date.now() + dur * 1000;
  timer.lastTickPlayed = null;
  timer.running = true;
  timer.visible = true;
  saveTimerState();
  scheduleNativeRestAlarm(timer.endTime);
  requestScreenWakeLock();
  renderTimerBar();
  ensureTimerLoop();
}

function toggleTimerPause() {
  unlockAudio();
  if (timer.remainSec <= 0) {
    startTimer(timer.totalSec || 90);
    return;
  }
  if (timer.running) {
    syncTimerFromClock(false);
    timer.running = false;
    timer.endTime = null;
    clearTimerLoop();
    cancelNativeRestAlarm();
    releaseScreenWakeLock();
  } else {
    timer.running = true;
    timer.endTime = Date.now() + timer.remainSec * 1000;
    timer.lastTickPlayed = null;
    scheduleNativeRestAlarm(timer.endTime);
    requestScreenWakeLock();
    ensureTimerLoop();
  }
  saveTimerState();
  renderTimerBar();
}

function adjustTimer(delta) {
  if (timer.running && timer.endTime) {
    timer.endTime = Math.max(Date.now() + 5000, timer.endTime + delta * 1000);
    timer.remainSec = Math.ceil((timer.endTime - Date.now()) / 1000);
    scheduleNativeRestAlarm(timer.endTime);
  } else {
    timer.remainSec = Math.max(5, timer.remainSec + delta);
  }
  if (timer.remainSec > timer.totalSec) timer.totalSec = timer.remainSec;
  timer.lastTickPlayed = null;
  saveTimerState();
  renderTimerBar();
}

function stopAndHideTimer() {
  clearTimerLoop();
  cancelNativeRestAlarm();
  releaseScreenWakeLock();
  timer.running = false;
  timer.endTime = null;
  timer.lastTickPlayed = null;
  timer.visible = false;
  saveTimerState();
  renderTimerBar();
}

// ==========================================
// 顶部栏与导航
// ==========================================
function renderHeader() {
  const { cycle, phase, envInfo } = getTodayContext();
  const sub = cycle.isPrep
    ? `第1周 ${formatShortDate(state.profile.planStartDate)} 启动 · 倒计时 ${cycle.daysUntilStart} 天`
    : `第 ${cycle.week}/16 周 · ${phase.shortName}`;
  $('#header-subtitle').textContent = sub;

  const pill = $('#btn-env-pill');
  const txt = $('#env-pill-text');
  if (envInfo.env === 'home') {
    pill.classList.add('is-home');
    txt.textContent = envInfo.isOverride ? '居家·手动' : '寒假居家';
  } else {
    pill.classList.remove('is-home');
    txt.textContent = envInfo.isOverride ? '健身房·手动' : '健身房';
  }
}

function switchTab(tab) {
  currentTab = tab;
  $$('.nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tab));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === `view-${tab}`));
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderCurrentView() {
  renderHeader();
  if (currentTab === 'today') renderTodayView();
  else if (currentTab === 'workout') renderWorkoutView();
  else if (currentTab === 'plan') renderPlanView();
  else if (currentTab === 'nutrition') renderNutritionView();
  else if (currentTab === 'body') renderBodyView();
}

// ==========================================
// 1. 今日视图 (Today)
// ==========================================
function renderTodayView() {
  const { today, cycle, phase, envInfo } = getTodayContext();
  const dow = getWeekdayMon1(today);
  const tpl = WEEKLY_TEMPLATE.find(d => d.dayOfWeek === dow) || WEEKLY_TEMPLATE[0];
  const wk = getCurrentWeekStats();
  const curWeight = getLatestWeight();
  const targetWeight = state.profile.targetWeightKg;
  const weightLost = Math.max(0, state.profile.startWeightKg - curWeight);
  const totalToLose = Math.max(0.1, state.profile.startWeightKg - targetWeight);
  const cutPct = Math.min(100, Math.round((weightLost / totalToLose) * 100));

  const nutriLog = state.nutritionLogs[today] || { waterL: 0, items: [] };
  const kcalIn = nutriLog.items.reduce((s, x) => s + (Number(x.kcal) || 0), 0);
  const proteinIn = nutriLog.items.reduce((s, x) => s + (Number(x.p) || 0), 0);
  const extraKcal = getTodayExtraKcal();
  const dynamicTargetKcal = state.profile.nutritionTargets.calories + Math.round(extraKcal * 0.45);
  const recentSport = getRecentExtraSportAlert();
  const todayDone = state.workouts.some(w => w.date === today);
  const activeDraft = state.activeDraft && hasDraftProgress(state.activeDraft) ? state.activeDraft : null;
  const heroTitle = activeDraft ? activeDraft.title : tpl.title;
  const heroSub = activeDraft ? (activeDraft.subtitle || tpl.subtitle) : tpl.subtitle;
  const heroEst = activeDraft ? (activeDraft.estMinutes || tpl.estMinutes) : tpl.estMinutes;
  const heroProgress = activeDraft ? countDraftSets(activeDraft) : null;
  const heroDayLabel = activeDraft
    ? (WEEKLY_TEMPLATE.find(d => d.dayOfWeek === activeDraft.dayOfWeek)?.shortDay || tpl.shortDay)
    : tpl.shortDay;

  // 寒假节点倒计时提示
  let scheduleNote = '';
  if (today < state.profile.winterBreakStart) {
    const daysToBreak = Math.ceil((new Date(state.profile.winterBreakStart + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
    scheduleNote = `距寒假居家模式还有 <b>${daysToBreak}</b> 天（${formatShortDate(state.profile.winterBreakStart)} 自动切换）`;
  } else if (today < state.profile.winterBreakEnd) {
    const daysToSchool = Math.ceil((new Date(state.profile.winterBreakEnd + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
    scheduleNote = `寒假居家模式中 · 距开学返校还有 <b>${daysToSchool}</b> 天（${formatShortDate(state.profile.winterBreakEnd)} 切回健身房）`;
  } else {
    scheduleNote = `返校健身房强化阶段 · 保持每周 4–5 练稳步推进`;
  }

  $('#view-today').innerHTML = `
    <div class="card card-hero ${envInfo.env === 'home' ? 'is-home' : ''}">
      <div class="card-head" style="margin-bottom:6px">
        <span class="card-kicker ${envInfo.env === 'home' ? 'orange' : ''}">
          ${esc(heroDayLabel)} · ${esc(phase.name)}
        </span>
        <span class="badge ${envInfo.env === 'home' ? 'orange' : 'accent'}">
          ${envInfo.env === 'home' ? '🏠 居家小器械' : '🏋️ 学校健身房'}
        </span>
      </div>
      <h2 style="margin:2px 0 4px;font-size:21px;font-weight:850">${esc(heroTitle)}</h2>
      <p class="muted" style="margin:0 0 10px">${esc(heroSub)} · 约 ${heroEst} 分钟</p>
      <div class="tags-row" style="margin-bottom:13px">
        <span class="badge accent">本周 ${wk.wkWorkouts.length}/5 练</span>
        ${activeDraft ? `<span class="badge purple">进行中 · ${heroProgress.done}/${heroProgress.total} 组</span>` : tpl.tags.map(t => `<span class="badge">${esc(t)}</span>`).join('')}
        ${activeDraft && activeDraft.isCustom ? `<span class="badge accent">已动态调整</span>` : ''}
        ${todayDone ? `<span class="badge accent">✓ 今日已打卡</span>` : ''}
      </div>
      <div class="btn-row">
        <button class="btn ${envInfo.env === 'home' ? 'btn-orange' : 'btn-primary'}" type="button" id="btn-go-today-workout">
          ${activeDraft ? `继续训练 (${heroProgress.done}/${heroProgress.total})` : (todayDone ? '查看/加练今日课' : '开始今日训练')}
        </button>
        <button class="btn btn-secondary" type="button" id="btn-open-extra-sport">
          + 额外球类/跑步
        </button>
      </div>
    </div>

    <div class="card">
      <div class="card-head" style="margin-bottom:8px">
        <div>
          <h3 class="card-title">今天状态快检</h3>
        </div>
        ${getSavedApiKey() ? `<span class="badge accent">AI 已配置</span>` : `<span class="badge">离线引擎</span>`}
      </div>
      <div class="dim" style="margin-bottom:6px">疲劳部位（可多选，选疲劳后自动互换至未疲劳肌群）：</div>
      <div class="preset-row" style="margin-bottom:10px">
        ${FATIGUE_OPTIONS.map(o => `<button class="chip ${smartFatigue.includes(o.id) ? 'active' : ''}" type="button" data-smart-fat="${o.id}">${o.icon} ${o.label}</button>`).join('')}
      </div>
      <div class="dim" style="margin-bottom:6px">今天可用时间：</div>
      <div class="preset-row" style="margin-bottom:10px">
        ${TIME_OPTIONS.map(o => `<button class="chip ${smartTimeBudget === o.id ? 'active' : ''}" type="button" data-smart-time="${o.id}">${o.label}</button>`).join('')}
        <button class="chip ${smartHasSportToday ? 'active' : ''}" type="button" id="btn-smart-sport">🏀 今天有球局</button>
      </div>
      <div class="field" style="margin-bottom:10px">
        <input class="input" id="smart-user-note" type="text" placeholder="可选：给 DeepSeek 补充状态，如“右小腿紧，想重点练背”" value="${esc(smartUserNote)}">
      </div>
      <div class="btn-row">
        <button class="btn btn-secondary sm" type="button" id="btn-run-local-smart">⚡ 本地智能推荐</button>
        <button class="btn btn-primary sm" type="button" id="btn-run-ai-smart" ${smartLoading ? 'disabled' : ''}>
          ${smartLoading ? 'AI 思考编排中…' : '🤖 DeepSeek AI 编排'}
        </button>
      </div>
      ${smartError ? `<div class="alert-banner" style="margin-top:10px">${esc(smartError)}</div>` : ''}
      ${smartRecommendation ? `
        <div class="smart-result-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
            <strong style="font-size:14px">${esc(smartRecommendation.title)}</strong>
            <span class="badge ${smartRecommendation.source === 'deepseek' ? 'purple' : 'accent'}">
              ${smartRecommendation.source === 'deepseek' ? 'DeepSeek AI' : '本地引擎'}
            </span>
          </div>
          <div class="dim" style="margin-bottom:6px">${esc(smartRecommendation.subtitle)} · 约 ${smartRecommendation.estMinutes} 分钟</div>
          <div class="smart-reason">${esc(smartRecommendation.coachReason)}</div>
          <div class="smart-ex-list">
            ${smartRecommendation.exercises.map(ex => `
              <div class="smart-ex-item">
                <span>${esc(ex.name)}</span>
                <span class="tabular dim">${ex.sets}×${esc(ex.reps)}${ex.weight ? ` · ${esc(ex.weight)}kg` : ''} · RPE ${esc(ex.rpe)}</span>
              </div>
            `).join('')}
          </div>
          <div class="smart-tweak-row">
            <input class="input" id="smart-tweak-input" type="text" placeholder="想改哪里？如：加一个弯举 / 删掉最后一个 / 组休改60s" value="${esc(smartTweakText)}">
            <button class="btn btn-secondary sm" type="button" id="btn-smart-tweak" ${smartTweaking ? 'disabled' : ''}>${smartTweaking ? '微调中…' : 'AI微调'}</button>
          </div>
          <div class="btn-row" style="margin-top:10px">
            <button class="btn btn-primary sm" type="button" id="btn-adopt-smart">✓ 采纳并开始训练</button>
            <button class="btn btn-ghost sm" type="button" id="btn-clear-smart" style="flex:0 0 auto">收起</button>
          </div>
        </div>
      ` : ''}
    </div>

    ${recentSport ? `
      <div class="alert-banner">
        <span style="font-size:18px;line-height:1">${recentSport.icon || '🏀'}</span>
        <div>
          <b>灵活负荷提醒：</b>${recentSport.date === today ? '今天' : '昨天'}已记录 <b>${esc(recentSport.name)} ${recentSport.minutes}分钟</b>（约消耗 ${recentSport.estKcal} kcal）。建议若感觉腿沉或疲惫，把今天主项减 1 组或控制在 RPE 7，并适当多补 200 kcal 碳水。
        </div>
      </div>
    ` : ''}

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">核心基准面板（点击设置可修改）</h3>
        <span class="badge purple">背部强化重点</span>
      </div>
      <div class="stats-grid">
        <div class="stat-box">
          <div class="stat-label">深蹲 5×5</div>
          <div class="stat-value">${state.profile.benchmarks.squat5x5}<span class="stat-unit">kg</span></div>
          <div class="dim">估1RM ${estimate1RM(state.profile.benchmarks.squat5x5, 5)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">卧推 5×5</div>
          <div class="stat-value">${state.profile.benchmarks.bench5x5}<span class="stat-unit">kg</span></div>
          <div class="dim">估1RM ${estimate1RM(state.profile.benchmarks.bench5x5, 5)}</div>
        </div>
        <div class="stat-box" style="border-color:rgba(255,107,53,0.35)">
          <div class="stat-label" style="color:var(--orange)">引体向上</div>
          <div class="stat-value" style="color:var(--orange)">${state.profile.benchmarks.pullupMax}<span class="stat-unit">次</span></div>
          <div class="dim">目标 12–15 次</div>
        </div>
      </div>
    </div>

    ${wk.wkSports.length ? `
      <div class="card">
        <div class="card-head"><h3 class="card-title">本周额外球类 / 跑步记录</h3></div>
        ${wk.wkSports.map(s => `
          <div class="log-item">
            <div>
              <div style="font-weight:700;font-size:13.5px">${esc(s.icon)} ${esc(s.name)} · ${s.minutes}分钟</div>
              <div class="dim">${formatShortDate(s.date)} · 约消耗 ${s.estKcal} kcal ${s.note ? `· ${esc(s.note)}` : ''}</div>
            </div>
            <button class="btn btn-ghost sm" type="button" data-del-sport="${s.id}">删</button>
          </div>
        `).join('')}
      </div>
    ` : ''}
  `;

  $('#btn-go-today-workout')?.addEventListener('click', () => {
    if (activeDraft) {
      selectedDayOfWeek = activeDraft.dayOfWeek;
    } else {
      selectedDayOfWeek = dow;
    }
    switchTab('workout');
  });
  $('#btn-open-extra-sport')?.addEventListener('click', openExtraSportModal);

  // 智能状态快检交互
  $$('[data-smart-fat]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.smartFat;
      if (id === 'fresh') {
        smartFatigue = ['fresh'];
      } else {
        smartFatigue = smartFatigue.filter(x => x !== 'fresh');
        if (smartFatigue.includes(id)) {
          smartFatigue = smartFatigue.filter(x => x !== id);
        } else {
          smartFatigue.push(id);
        }
        if (!smartFatigue.length) smartFatigue = ['fresh'];
      }
      smartError = '';
      renderTodayView();
    });
  });

  $$('[data-smart-time]').forEach(btn => {
    btn.addEventListener('click', () => {
      smartTimeBudget = btn.dataset.smartTime;
      renderTodayView();
    });
  });

  $('#btn-smart-sport')?.addEventListener('click', () => {
    smartHasSportToday = !smartHasSportToday;
    renderTodayView();
  });

  $('#smart-user-note')?.addEventListener('input', (e) => {
    smartUserNote = e.target.value;
  });

  $('#btn-run-local-smart')?.addEventListener('click', () => {
    smartError = '';
    smartRecommendation = recommendTodayLocal({
      state,
      todayStr: today,
      weekNum: cycle.week,
      env: envInfo.env,
      fatigue: smartFatigue,
      timeBudget: smartTimeBudget,
      hasSportToday: smartHasSportToday
    });
    renderTodayView();
    showToast('已生成本地智能排课建议');
  });

  $('#btn-run-ai-smart')?.addEventListener('click', async () => {
    const apiKey = getSavedApiKey();
    if (!apiKey) {
      smartError = '尚未填写 DeepSeek API Key，请点右上角 ⚙ 设置填写（仅保存在本机浏览器）。';
      renderTodayView();
      return;
    }
    smartLoading = true;
    smartError = '';
    renderTodayView();
    try {
      const aiCfg = state.profile.aiConfig || DEFAULT_PROFILE.aiConfig;
      smartRecommendation = await requestDeepSeekPlan({
        apiKey,
        baseUrl: aiCfg.baseUrl,
        model: aiCfg.model,
        state,
        todayStr: today,
        weekNum: cycle.week,
        env: envInfo.env,
        fatigue: smartFatigue,
        timeBudget: smartTimeBudget,
        hasSportToday: smartHasSportToday,
        userNote: smartUserNote.trim()
      });
      showToast('DeepSeek AI 编排完成！');
    } catch (err) {
      smartError = err?.message || 'AI 调用失败，可先使用「本地智能推荐」。';
    } finally {
      smartLoading = false;
      renderTodayView();
    }
  });

  $('#smart-tweak-input')?.addEventListener('input', (e) => {
    smartTweakText = e.target.value;
  });

  $('#btn-smart-tweak')?.addEventListener('click', async () => {
    if (!smartRecommendation) return;
    const apiKey = getSavedApiKey();
    if (!apiKey) {
      smartError = 'AI 微调需要先在右上角 ⚙ 设置填写 DeepSeek API Key。';
      renderTodayView();
      return;
    }
    const inst = (smartTweakText || '').trim();
    if (!inst) {
      showToast('先输入你想调整的内容，例如“加一个哑铃弯举”');
      return;
    }
    smartTweaking = true;
    smartError = '';
    renderTodayView();
    try {
      const aiCfg = state.profile.aiConfig || DEFAULT_PROFILE.aiConfig;
      const mod = await requestDeepSeekModifyWorkout({
        apiKey,
        baseUrl: aiCfg.baseUrl,
        model: aiCfg.model,
        currentWorkout: smartRecommendation,
        instruction: inst,
        env: envInfo.env,
        profile: state.profile,
        weekNum: cycle.week
      });
      smartRecommendation = {
        ...smartRecommendation,
        source: 'deepseek',
        title: mod.title,
        subtitle: mod.subtitle,
        estMinutes: mod.estMinutes,
        coachReason: `已微调：${mod.changeSummary}`,
        exercises: mod.exercises
      };
      smartTweakText = '';
      showToast('已按你的要求完成微调！');
    } catch (err) {
      smartError = err?.message || 'AI 微调失败，请重试';
    } finally {
      smartTweaking = false;
      renderTodayView();
    }
  });

  $('#btn-adopt-smart')?.addEventListener('click', () => {
    if (!smartRecommendation) return;
    const rec = smartRecommendation;
    selectedDayOfWeek = rec.dayOfWeek || dow;
    const newDraft = {
      date: today,
      dayOfWeek: selectedDayOfWeek,
      week: cycle.week,
      phaseId: phase.id,
      env: envInfo.env,
      code: rec.code || 'UPPER-B',
      title: rec.title,
      subtitle: rec.subtitle,
      estMinutes: rec.estMinutes || 60,
      startedAt: Date.now(),
      isCustom: true,
      edited: true,
      note: rec.source === 'deepseek' ? '[DeepSeek AI 编排] ' : '[本地智能调度] ',
      exercises: rec.exercises.map(ex => ({
        id: ex.id,
        category: ex.category,
        name: ex.name,
        equip: ex.equip,
        cue: ex.cue,
        restSec: ex.restSec,
        fixedNote: ex.fixedNote || '',
        sets: Array.from({ length: ex.sets }, () => ({
          weight: ex.weight ?? '',
          reps: ex.reps,
          rpe: ex.rpe,
          done: false
        }))
      }))
    };
    syncDraftToStore(newDraft);
    showToast(`已采纳：${rec.title}`);
    switchTab('workout');
  });

  $('#btn-clear-smart')?.addEventListener('click', () => {
    smartRecommendation = null;
    smartError = '';
    renderTodayView();
  });

  $$('[data-del-sport]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.extraSports = state.extraSports.filter(s => s.id !== btn.dataset.delSport);
      persist();
      renderTodayView();
      showToast('已删除该运动记录');
    });
  });
}

// ==========================================
// 2. 训练执行与记录视图 (Workout Logger)
// ==========================================
function renderWorkoutView() {
  const { cycle, phase, envInfo } = getTodayContext();
  const wk = getCurrentWeekStats();
  const draft = ensureWorkoutDraft(selectedDayOfWeek, envInfo.env, cycle.week);
  const tpl = WEEKLY_TEMPLATE.find(d => d.dayOfWeek === selectedDayOfWeek) || WEEKLY_TEMPLATE[0];

  $('#view-workout').innerHTML = `
    <div class="day-strip">
      ${WEEKLY_TEMPLATE.map(d => `
        <button class="day-pill ${d.dayOfWeek === selectedDayOfWeek ? 'is-active' : ''} ${wk.doneDays.has(d.dayOfWeek) ? 'is-done' : ''}" type="button" data-day="${d.dayOfWeek}">
          <span class="d-name">${d.shortDay.replace('周', '')}</span>
          <span class="dim" style="font-size:9.5px">${d.type === 'strength' ? '力' : d.type === 'cardio' ? '氧' : '休'}</span>
          <span class="d-dot"></span>
        </button>
      `).join('')}
    </div>

    <div class="card">
      <div class="card-head" style="margin-bottom:6px">
        <div>
          <span class="card-kicker ${envInfo.env === 'home' ? 'orange' : ''}">W${cycle.week} · ${esc(phase.shortName)} · ${envInfo.env === 'home' ? '居家模式' : '健身房模式'}</span>
          <h2 style="margin:2px 0 0;font-size:18px;font-weight:800">${esc(draft.title)}</h2>
        </div>
        <button class="btn btn-secondary sm" type="button" id="btn-swap-env-inline">
          换${envInfo.env === 'home' ? '健身房' : '居家'}
        </button>
      </div>
      <div class="dim" style="margin-bottom:10px">${esc(phase.intensityHint)}</div>
      <div class="preset-row" style="margin-bottom:10px">
        <span class="dim" style="align-self:center;margin-right:2px">计时器:</span>
        ${[60, 90, 120, 180].map(sec => `<button class="chip" type="button" data-quick-timer="${sec}">${sec}s</button>`).join('')}
      </div>
      <div class="btn-row">
        <button class="btn btn-secondary sm" type="button" id="btn-add-custom-ex">+ 添加动作</button>
        <button class="btn btn-primary sm" type="button" id="btn-ai-mod-workout">🤖 AI 改动作</button>
      </div>
    </div>

    ${tpl.warmup && tpl.warmup.length ? `
      <details class="warmup-box">
        <summary>▸ 展开今日动态热身清单（${tpl.warmup.length} 项）</summary>
        <ul>${tpl.warmup.map(i => `<li>${esc(i)}</li>`).join('')}</ul>
      </details>
    ` : ''}

    ${draft.exercises.map((ex, exIdx) => `
      <div class="ex-card ${ex.category === 'back_priority' ? 'is-back' : ''}">
        <div class="ex-head">
          <div style="min-width:0;flex:1">
            <div class="ex-name">${esc(ex.name)}</div>
            <div class="tags-row" style="margin-top:4px">
              <span class="badge">${esc(ex.equip)}</span>
              ${ex.category === 'back_priority' ? `<span class="badge orange">背部强化</span>` : ''}
              ${ex.restSec > 0 ? `<span class="badge blue">休 ${ex.restSec}s</span>` : ''}
              ${ex.fixedNote ? `<span class="dim" style="align-self:center">${esc(ex.fixedNote)}</span>` : ''}
            </div>
          </div>
          <div class="ex-tools">
            ${exIdx > 0 ? `<button class="ex-tool-btn" type="button" data-move-ex="${exIdx}-up" title="上移">↑</button>` : ''}
            ${exIdx < draft.exercises.length - 1 ? `<button class="ex-tool-btn" type="button" data-move-ex="${exIdx}-down" title="下移">↓</button>` : ''}
            <button class="ex-tool-btn" type="button" data-edit-ex="${exIdx}" title="编辑动作">✎</button>
            <button class="ex-tool-btn danger" type="button" data-del-ex="${exIdx}" title="删除动作">×</button>
          </div>
        </div>
        <div class="ex-cue">${esc(ex.cue)}</div>
        <div class="set-table">
          <div class="set-header">
            <span>组</span>
            <span>重量 kg</span>
            <span>次数/时长</span>
            <span>RPE</span>
            <span>完成</span>
          </div>
          ${ex.sets.map((s, sIdx) => `
            <div class="set-row ${s.done ? 'done' : ''}">
              <span class="set-num">${sIdx + 1}</span>
              <input class="set-input" type="number" inputmode="decimal" step="0.5" placeholder="自重" value="${esc(s.weight)}" data-ex="${exIdx}" data-set="${sIdx}" data-field="weight">
              <input class="set-input" type="text" placeholder="次" value="${esc(s.reps)}" data-ex="${exIdx}" data-set="${sIdx}" data-field="reps">
              <input class="set-input" type="number" inputmode="decimal" step="0.5" min="5" max="10" placeholder="RPE" value="${esc(s.rpe)}" data-ex="${exIdx}" data-set="${sIdx}" data-field="rpe">
              <button class="set-check" type="button" data-toggle-set="${exIdx}-${sIdx}" aria-label="标记完成">
                ${s.done ? '✓' : '○'}
              </button>
            </div>
          `).join('')}
        </div>
        <div class="ex-footer">
          <div class="btn-row" style="gap:6px">
            <button class="btn btn-ghost sm" type="button" data-add-set="${exIdx}">+ 加一组</button>
            ${ex.sets.length > 1 ? `<button class="btn btn-ghost sm" type="button" data-rem-set="${exIdx}">- 删一组</button>` : ''}
          </div>
          <span class="dim tabular">${ex.sets.filter(x => x.done).length}/${ex.sets.length} 组</span>
        </div>
      </div>
    `).join('')}

    <div class="card">
      <div class="field" style="margin-bottom:10px">
        <label>今日体感 / 动作笔记（可选）</label>
        <textarea class="textarea" id="workout-note-input" rows="2" placeholder="例如：深蹲状态很好；引体第4组开始借力…">${esc(draft.note || '')}</textarea>
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" type="button" id="btn-finish-workout">✓ 完成并保存本次训练</button>
        <button class="btn btn-ghost" type="button" id="btn-reset-draft" style="flex:0 0 auto">重置</button>
      </div>
    </div>
  `;

  // 绑定事件
  $$('[data-day]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedDayOfWeek = Number(btn.dataset.day);
      renderWorkoutView();
    });
  });

  $('#btn-swap-env-inline')?.addEventListener('click', toggleEnvMode);
  $('#btn-add-custom-ex')?.addEventListener('click', () => openExerciseEditorModal(draft, -1));
  $('#btn-ai-mod-workout')?.addEventListener('click', () => openAIModifyWorkoutModal(draft, envInfo.env, cycle.week));

  $$('[data-quick-timer]').forEach(btn => {
    btn.addEventListener('click', () => startTimer(Number(btn.dataset.quickTimer)));
  });

  $$('[data-move-ex]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [idxStr, dir] = btn.dataset.moveEx.split('-');
      const idx = Number(idxStr);
      const target = dir === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= draft.exercises.length) return;
      const tmp = draft.exercises[idx];
      draft.exercises[idx] = draft.exercises[target];
      draft.exercises[target] = tmp;
      draft.edited = true;
      syncDraftToStore(draft);
      renderWorkoutView();
    });
  });

  $$('[data-edit-ex]').forEach(btn => {
    btn.addEventListener('click', () => openExerciseEditorModal(draft, Number(btn.dataset.editEx)));
  });

  $$('[data-del-ex]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.delEx);
      if (draft.exercises.length <= 1) {
        showToast('至少保留 1 个动作');
        return;
      }
      if (!confirm(`确认从本次训练中删除「${draft.exercises[idx].name}」？`)) return;
      draft.exercises.splice(idx, 1);
      draft.edited = true;
      syncDraftToStore(draft);
      renderWorkoutView();
      showToast('已删除动作并保存');
    });
  });

  // 关键修复：input 事件实时落盘，手机输完数字直接退后台/熄屏也不会丢！
  const saveSetField = (inp) => {
    const exIdx = Number(inp.dataset.ex);
    const sIdx = Number(inp.dataset.set);
    const field = inp.dataset.field;
    if (!draft.exercises[exIdx] || !draft.exercises[exIdx].sets[sIdx]) return;
    draft.exercises[exIdx].sets[sIdx][field] = inp.value;
    draft.edited = true;
    syncDraftToStore(draft);
  };
  $$('.set-input').forEach(inp => {
    inp.addEventListener('input', () => saveSetField(inp));
    inp.addEventListener('change', () => saveSetField(inp));
  });

  $$('[data-toggle-set]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [exIdx, sIdx] = btn.dataset.toggleSet.split('-').map(Number);
      const ex = draft.exercises[exIdx];
      const s = ex.sets[sIdx];
      s.done = !s.done;
      draft.edited = true;
      syncDraftToStore(draft);
      if (s.done) {
        if (state.profile.settings.soundEnabled) {
          playCheckSound(state.profile.settings.soundVolume);
        }
        if (state.profile.settings.autoStartTimer && ex.restSec > 0) {
          startTimer(ex.restSec);
        }
      }
      renderWorkoutView();
    });
  });

  $$('[data-add-set]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ex = draft.exercises[Number(btn.dataset.addSet)];
      const last = ex.sets[ex.sets.length - 1] || { weight: '', reps: '8', rpe: '8' };
      ex.sets.push({ weight: last.weight, reps: last.reps, rpe: last.rpe, done: false });
      draft.edited = true;
      syncDraftToStore(draft);
      renderWorkoutView();
    });
  });

  $$('[data-rem-set]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ex = draft.exercises[Number(btn.dataset.remSet)];
      if (ex.sets.length > 1) {
        ex.sets.pop();
        draft.edited = true;
        syncDraftToStore(draft);
        renderWorkoutView();
      }
    });
  });

  $('#workout-note-input')?.addEventListener('input', (e) => {
    draft.note = e.target.value;
    draft.edited = true;
    syncDraftToStore(draft);
  });

  $('#btn-reset-draft')?.addEventListener('click', () => {
    if (!confirm('重置今天的未保存草稿为默认推荐负荷？')) return;
    if (state.draftsByKey) delete state.draftsByKey[getDraftKey(draft.dayOfWeek, draft.env)];
    state.activeDraft = null;
    persist();
    renderWorkoutView();
  });

  $('#btn-finish-workout')?.addEventListener('click', () => {
    const doneSets = draft.exercises.reduce((sum, e) => sum + e.sets.filter(s => s.done).length, 0);
    if (doneSets === 0 && !confirm('你还没有勾选完成的组数，确定要直接保存吗？')) return;

    let totalVolume = 0;
    const savedExercises = draft.exercises.map(ex => {
      const sets = ex.sets.map(s => {
        const w = Number(s.weight) || 0;
        const rNum = parseInt(String(s.reps), 10) || 0;
        if (s.done && w > 0 && rNum > 0) totalVolume += w * rNum;
        return { ...s };
      });
      return { id: ex.id, category: ex.category, name: ex.name, sets };
    });

    const durationMin = Math.max(15, Math.round((Date.now() - (draft.startedAt || Date.now())) / 60000));
    const finishDate = draft.date || getTodayStr();
    const newWorkout = {
      id: `wk_${Date.now()}`,
      date: finishDate,
      dayOfWeek: draft.dayOfWeek,
      week: draft.week,
      phaseId: draft.phaseId,
      env: draft.env,
      code: draft.code,
      title: draft.title,
      durationMin,
      note: draft.note || '',
      totalVolume: Math.round(totalVolume),
      exercises: savedExercises,
      completedAt: Date.now()
    };

    // 备份旧引用，只有确认 localStorage 真正落盘后才清理草稿，彻底避免丢失已完成记录
    const prevDraftsByKey = state.draftsByKey ? JSON.parse(JSON.stringify(state.draftsByKey)) : {};
    const prevActive = state.activeDraft;

    state.workouts.push(newWorkout);
    if (state.draftsByKey) {
      delete state.draftsByKey[getDraftKey(draft.dayOfWeek, draft.env)];
      // 顺带清理同日期同课表槽位的旧残留草稿（防止切换场地/重排后冒出半完成旧进度）
      for (const k of Object.keys(state.draftsByKey)) {
        const d = state.draftsByKey[k];
        if (d && d.date === finishDate && d.code === draft.code) {
          delete state.draftsByKey[k];
        }
      }
    }
    state.activeDraft = null;

    const ok = persist();
    let verified = false;
    try {
      const checkRaw = localStorage.getItem('apex_athlete_state_v1');
      verified = !!checkRaw && checkRaw.includes(newWorkout.id);
    } catch {}

    if (!ok || !verified) {
      // 回滚内存状态，保留草稿让用户可重试或先导出备份
      state.workouts = state.workouts.filter(w => w.id !== newWorkout.id);
      state.draftsByKey = prevDraftsByKey;
      state.activeDraft = prevActive;
      showToast('⚠️ 保存未成功写入手机存储，已保留当前草稿！请先检查浏览器存储空间或导出JSON备份。', 4200);
      return;
    }

    stopAndHideTimer();
    showToast(`✓ 已保存！总容量 ${Math.round(totalVolume)} kg`, 2800);
    switchTab('plan');
  });
}

// ==========================================
// 3. 16 周周期化计划 & 训练记录视图 (Plan)
// ==========================================
function renderPlanView() {
  const { cycle } = getTodayContext();
  if (!previewWeekNum) previewWeekNum = cycle.week;
  const weeks = Array.from({ length: 16 }, (_, i) => i + 1);
  const recentWorkouts = [...state.workouts].reverse().slice(0, 20);
  const preview = buildWeekSchedulePreview(previewWeekNum, previewEnvOverride, state.profile);

  $('#view-plan').innerHTML = `
    <div class="card">
      <div class="card-head">
        <div>
          <span class="card-kicker">16-Week Macrocycle</span>
          <h2 class="card-title" style="font-size:17px">点击任意周查看该周完整训练内容</h2>
        </div>
        <span class="badge accent">当前 W${cycle.week}</span>
      </div>
      <div class="muted" style="margin-bottom:10px">
        开始：${state.profile.planStartDate} · 寒假居家：<b>${formatShortDate(state.profile.winterBreakStart)}</b> – <b>${formatShortDate(state.profile.winterBreakEnd)}</b>（10kg×2哑铃+弹力带）
      </div>
      <div class="week-grid">
        ${weeks.map(wkNum => {
          const ph = getPhaseForWeek(wkNum);
          const isDeload = ph.id.startsWith('deload');
          const isHome = ph.defaultEnv === 'home';
          const isCur = wkNum === cycle.week;
          const isSel = wkNum === previewWeekNum;
          const wkStart = addDays(state.profile.planStartDate, (wkNum - 1) * 7);
          return `
            <button type="button" data-preview-week="${wkNum}" class="week-cell ${isHome ? 'is-home' : ''} ${isDeload ? 'is-deload' : ''} ${isCur ? 'is-current' : ''} ${isSel ? 'is-selected' : ''}">
              <div class="wk-num" style="color:${ph.color}">W${wkNum}</div>
              <div class="wk-env">${isHome ? '🏠 居家' : '🏋️ 健身房'}</div>
              <div class="dim" style="font-size:9.5px">${formatShortDate(wkStart)}</div>
            </button>
          `;
        }).join('')}
      </div>
    </div>

    <div class="card" id="week-preview-card">
      <div class="card-head" style="margin-bottom:6px">
        <div>
          <span class="card-kicker" style="color:${preview.phase.color}">
            第 ${preview.weekNum} 周预览 · ${formatShortDate(preview.wkStart)} – ${formatShortDate(preview.wkEnd)}
          </span>
          <h3 class="card-title">${esc(preview.phase.name)}</h3>
        </div>
      </div>
      <div class="muted" style="margin-bottom:8px">${esc(preview.phase.focus)}</div>
      <div class="dim" style="margin-bottom:10px">${esc(preview.phase.intensityHint)}</div>
      <div class="seg-control" style="margin-bottom:10px">
        <button class="seg-btn ${preview.env === 'gym' ? 'active' : ''}" type="button" data-preview-env="gym">🏋️ 健身房版</button>
        <button class="seg-btn ${preview.env === 'home' ? 'active' : ''}" type="button" data-preview-env="home">🏠 居家版 (10kg×2+弹力带)</button>
      </div>
      <div class="preview-days-list">
        ${preview.days.map(d => `
          <details class="preview-day-box" ${d.dayOfWeek === 1 ? 'open' : ''}>
            <summary>
              <span class="preview-day-title">
                <strong>${d.shortDay}</strong> · ${esc(d.title)}
              </span>
              <span class="dim tabular">${formatShortDate(d.date)} · ${d.exercises.length}项</span>
            </summary>
            <div class="preview-ex-list">
              ${d.exercises.map(ex => `
                <div class="preview-ex-row">
                  <div style="min-width:0">
                    <div style="font-size:12.5px;font-weight:700">${esc(ex.name)}</div>
                    <div class="dim">${esc(ex.equip)}${ex.category === 'back_priority' ? ' · 背部重点' : ''}</div>
                  </div>
                  <div class="tabular" style="text-align:right;flex-shrink:0">
                    <div style="font-size:12px;font-weight:700;color:var(--accent)">${ex.sets} × ${esc(ex.reps)}</div>
                    <div class="dim">${ex.weight ? `${ex.weight}kg · ` : ''}RPE ${esc(ex.rpe)}</div>
                  </div>
                </div>
              `).join('')}
            </div>
          </details>
        `).join('')}
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3 class="card-title">阶段规划明细</h3></div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${PERIOD_PHASES.map(ph => `
          <div class="phase-card" style="border-left-color:${ph.color}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px">
              <strong style="font-size:13.5px">${esc(ph.name)}</strong>
              <span class="badge">W${ph.weeks[0]}${ph.weeks.length > 1 ? `–${ph.weeks[ph.weeks.length - 1]}` : ''}</span>
            </div>
            <div class="muted" style="font-size:12px;margin-bottom:3px">${esc(ph.focus)}</div>
            <div class="dim">${esc(ph.intensityHint)}</div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="card" id="ai-analysis-card">
      <div class="card-head" style="margin-bottom:6px">
        <div>
          <span class="card-kicker purple">AI Coach Review</span>
          <h3 class="card-title">🤖 AI 训练情况分析（当天 / 周期）</h3>
        </div>
        ${getSavedApiKey() ? `<span class="badge accent">已配置</span>` : `<span class="badge">需填Key</span>`}
      </div>
      <div class="dim" style="margin-bottom:8px">
        分析你当天或所选周期（当前选中 <b>W${preview.weekNum} · ${esc(preview.phase.shortName)}</b>）的完成度、容量、背部刺激与恢复风险，报告自动保存到本机。
      </div>
      <div class="field" style="margin-bottom:8px">
        <input class="input" id="ai-analysis-q" type="text" placeholder="可选：补充想问的重点，如“本周背部练够了吗？”" value="${esc(analysisQuestion)}">
      </div>
      <div class="btn-row" style="flex-wrap:wrap">
        <button class="btn btn-secondary sm" type="button" data-ai-analyze="day" ${analysisLoading ? 'disabled' : ''}>${analysisLoading ? '分析中…' : '分析今天训练'}</button>
        <button class="btn btn-primary sm" type="button" data-ai-analyze="week" ${analysisLoading ? 'disabled' : ''}>${analysisLoading ? '分析中…' : `分析 W${preview.weekNum}`}</button>
        <button class="btn btn-secondary sm" type="button" data-ai-analyze="phase" ${analysisLoading ? 'disabled' : ''}>${analysisLoading ? '分析中…' : `分析${esc(preview.phase.shortName)}`}</button>
      </div>
      ${analysisError ? `<div class="alert-banner" style="margin-top:10px">${esc(analysisError)}</div>` : ''}
      ${(() => {
        const reports = state.aiReports || [];
        const shown = reports.find(r => r.id === activeReportId) || reports[0];
        if (!shown) return '';
        return `
          <div class="smart-result-box" style="margin-top:10px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
              <strong style="font-size:13.5px">${esc(shown.scopeLabel)}</strong>
              <span class="badge accent tabular">评分 ${shown.score}/10</span>
            </div>
            <div class="smart-reason" style="font-weight:700">${esc(shown.headline)}</div>
            ${shown.highlights?.length ? `<div class="analysis-sec"><div class="analysis-lbl accent">✓ 训练亮点</div><ul>${shown.highlights.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
            ${shown.risks?.length ? `<div class="analysis-sec"><div class="analysis-lbl orange">! 风险与不足</div><ul>${shown.risks.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
            ${shown.recommendations?.length ? `<div class="analysis-sec"><div class="analysis-lbl blue">→ 调整建议</div><ul>${shown.recommendations.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
            ${shown.nextStep ? `<div class="dim" style="margin-top:6px"><b>下一步重点：</b>${esc(shown.nextStep)}</div>` : ''}
            ${reports.length > 1 ? `
              <div class="preset-row" style="margin-top:8px">
                ${reports.slice(0, 5).map(r => `<button class="chip ${r.id === shown.id ? 'active' : ''}" type="button" data-pick-report="${r.id}">${esc(r.scopeLabel)}</button>`).join('')}
              </div>
            ` : ''}
          </div>
        `;
      })()}
    </div>

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">历史训练记录（${state.workouts.length} 次）</h3>
        <button class="btn btn-secondary sm" type="button" id="btn-export-csv-inline">导出 CSV</button>
      </div>
      ${recentWorkouts.length === 0 ? `<div class="chart-empty">还没有已保存的训练记录，去“训练”页打卡第一堂课吧！</div>` : recentWorkouts.map(w => `
        <div class="log-item">
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:13.5px">
              ${esc(w.title)}
              <span class="badge ${w.env === 'home' ? 'orange' : 'accent'}" style="margin-left:4px">${w.env === 'home' ? '居家' : '健身房'}</span>
            </div>
            <div class="dim">
              ${w.date} · W${w.week} · 容量 ${w.totalVolume || 0} kg · ${w.durationMin || 0} 分钟
              ${w.note ? `<br/>备注：${esc(w.note)}` : ''}
            </div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0">
            <button class="btn btn-secondary sm" type="button" data-edit-wk="${w.id}">编辑</button>
            <button class="btn btn-secondary sm" type="button" data-analyze-wk="${w.id}">AI分析</button>
            <button class="btn btn-ghost sm" type="button" data-del-wk="${w.id}">删</button>
          </div>
        </div>
      `).join('')}
    </div>
  `;

  $('#ai-analysis-q')?.addEventListener('input', (e) => {
    analysisQuestion = e.target.value;
  });

  const runAnalysis = async ({ scopeType, scopeLabel, workouts, sports, metrics, extraContext }) => {
    const apiKey = getSavedApiKey();
    if (!apiKey) {
      analysisError = '尚未填写 DeepSeek API Key，请点右上角 ⚙ 设置填写（仅保存在本机）。';
      renderPlanView();
      return;
    }
    analysisLoading = true;
    analysisError = '';
    renderPlanView();
    try {
      const aiCfg = state.profile.aiConfig || DEFAULT_PROFILE.aiConfig;
      const report = await requestDeepSeekAnalyzeTraining({
        apiKey,
        baseUrl: aiCfg.baseUrl,
        model: aiCfg.model,
        scopeType,
        scopeLabel,
        profile: state.profile,
        workouts,
        sports,
        metrics,
        extraContext,
        userQuestion: analysisQuestion.trim()
      });
      if (!Array.isArray(state.aiReports)) state.aiReports = [];
      state.aiReports.unshift(report);
      state.aiReports = state.aiReports.slice(0, 15);
      activeReportId = report.id;
      analysisQuestion = '';
      persist();
      showToast(`已完成「${scopeLabel}」分析！`);
    } catch (err) {
      analysisError = err?.message || 'AI 分析失败，请重试';
    } finally {
      analysisLoading = false;
      renderPlanView();
    }
  };

  $$('[data-ai-analyze]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.aiAnalyze;
      const today = getTodayStr();
      if (mode === 'day') {
        const wList = state.workouts.filter(w => w.date === today);
        // 若今天还有进行中的草稿也一并传给 AI 供参考
        if (!wList.length && state.activeDraft && hasDraftProgress(state.activeDraft)) {
          wList.push({ ...state.activeDraft, totalVolume: 0, durationMin: 0 });
        }
        runAnalysis({
          scopeType: 'day',
          scopeLabel: `今日复盘 ${formatShortDate(today)}`,
          workouts: wList,
          sports: state.extraSports.filter(s => s.date === today),
          metrics: state.bodyMetrics.filter(m => m.date === today),
          extraContext: `今日日期 ${today}，处于第 ${cycle.week} 周。`
        });
      } else if (mode === 'week') {
        const wkNum = preview.weekNum;
        runAnalysis({
          scopeType: 'week',
          scopeLabel: `W${wkNum} 周复盘 (${formatShortDate(preview.wkStart)}-${formatShortDate(preview.wkEnd)})`,
          workouts: state.workouts.filter(w => w.week === wkNum || (w.date >= preview.wkStart && w.date <= preview.wkEnd)),
          sports: state.extraSports.filter(s => s.date >= preview.wkStart && s.date <= preview.wkEnd),
          metrics: state.bodyMetrics.filter(m => m.date >= preview.wkStart && m.date <= preview.wkEnd),
          extraContext: `阶段「${preview.phase.name}」，目标重点：${preview.phase.focus}`
        });
      } else {
        const ph = preview.phase;
        const pStart = addDays(state.profile.planStartDate, (ph.weeks[0] - 1) * 7);
        const pEnd = addDays(state.profile.planStartDate, ph.weeks[ph.weeks.length - 1] * 7 - 1);
        runAnalysis({
          scopeType: 'phase',
          scopeLabel: `${ph.shortName} (W${ph.weeks[0]}-W${ph.weeks[ph.weeks.length - 1]})`,
          workouts: state.workouts.filter(w => ph.weeks.includes(w.week) || (w.date >= pStart && w.date <= pEnd)),
          sports: state.extraSports.filter(s => s.date >= pStart && s.date <= pEnd),
          metrics: state.bodyMetrics.filter(m => m.date >= pStart && m.date <= pEnd),
          extraContext: `阶段目标：${ph.focus}；强度要求：${ph.intensityHint}`
        });
      }
    });
  });

  $$('[data-pick-report]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeReportId = btn.dataset.pickReport;
      renderPlanView();
    });
  });

  $$('[data-analyze-wk]').forEach(btn => {
    btn.addEventListener('click', () => {
      const w = state.workouts.find(x => x.id === btn.dataset.analyzeWk);
      if (!w) return;
      runAnalysis({
        scopeType: 'single',
        scopeLabel: `${formatShortDate(w.date)} ${w.title}`,
        workouts: [w],
        sports: state.extraSports.filter(s => s.date === w.date),
        metrics: state.bodyMetrics.filter(m => m.date === w.date),
        extraContext: `单次训练深挖复盘，属于第 ${w.week} 周。`
      });
      $('#ai-analysis-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  $$('[data-preview-week]').forEach(btn => {
    btn.addEventListener('click', () => {
      previewWeekNum = Number(btn.dataset.previewWeek);
      previewEnvOverride = null; // 切换周时默认显示该周对应的预设场地
      renderPlanView();
    });
  });

  $$('[data-preview-env]').forEach(btn => {
    btn.addEventListener('click', () => {
      previewEnvOverride = btn.dataset.previewEnv;
      renderPlanView();
    });
  });

  $('#btn-export-csv-inline')?.addEventListener('click', () => {
    exportWorkoutsCSV(state);
    showToast('已导出 CSV 训练明细表');
  });

  $$('[data-edit-wk]').forEach(btn => {
    btn.addEventListener('click', () => openEditWorkoutModal(btn.dataset.editWk));
  });

  $$('[data-del-wk]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!confirm('确认删除这条训练记录？')) return;
      state.workouts = state.workouts.filter(w => w.id !== btn.dataset.delWk);
      persist();
      renderPlanView();
      showToast('已删除训练记录');
    });
  });
}

// ==========================================
// 4. 减脂饮食估算视图 (Nutrition)
// ==========================================
function renderNutritionView() {
  const today = getTodayStr();
  const log = state.nutritionLogs[today] || { waterL: 0, items: [] };
  const t = state.profile.nutritionTargets;
  const extraKcal = getTodayExtraKcal();
  const dynTarget = t.calories + Math.round(extraKcal * 0.45);

  const sumK = log.items.reduce((s, x) => s + (Number(x.kcal) || 0), 0);
  const sumP = log.items.reduce((s, x) => s + (Number(x.p) || 0), 0);
  const sumC = log.items.reduce((s, x) => s + (Number(x.c) || 0), 0);
  const sumF = log.items.reduce((s, x) => s + (Number(x.f) || 0), 0);
  const remainK = dynTarget - sumK;

  $('#view-nutrition').innerHTML = `
    <div class="card card-hero">
      <div class="card-head" style="margin-bottom:8px">
        <div>
          <span class="card-kicker">食堂 / 外卖估算模式</span>
          <h2 class="card-title" style="font-size:18px">今日剩余 ${remainK >= 0 ? remainK : 0} kcal</h2>
        </div>
        <span class="badge ${remainK < 0 ? 'orange' : 'accent'}">${remainK < 0 ? `超 ${Math.abs(remainK)}` : '减脂达标区'}</span>
      </div>
      <div class="progress-track" style="height:10px;margin-bottom:8px">
        <div class="progress-fill ${remainK < 0 ? 'orange' : ''}" style="width:${Math.min(100, (sumK / Math.max(1, dynTarget)) * 100)}%"></div>
      </div>
      <div class="muted" style="margin-bottom:12px">
        已摄入 <b>${sumK}</b> / 目标 ${dynTarget} kcal ${extraKcal > 0 ? `<span style="color:var(--orange)">(含额外运动补碳水 +${Math.round(extraKcal * 0.45)})</span>` : ''}
      </div>
      <div class="stats-grid">
        <div class="stat-box">
          <div class="stat-label">蛋白质</div>
          <div class="stat-value" style="font-size:16px;color:var(--orange)">${sumP}<span class="stat-unit">/${t.proteinG}g</span></div>
          <div class="progress-track" style="margin-top:5px"><div class="progress-fill orange" style="width:${Math.min(100, sumP / Math.max(1, t.proteinG) * 100)}%"></div></div>
        </div>
        <div class="stat-box">
          <div class="stat-label">碳水</div>
          <div class="stat-value" style="font-size:16px;color:var(--blue)">${sumC}<span class="stat-unit">/${t.carbsG}g</span></div>
          <div class="progress-track" style="margin-top:5px"><div class="progress-fill blue" style="width:${Math.min(100, sumC / Math.max(1, t.carbsG) * 100)}%"></div></div>
        </div>
        <div class="stat-box">
          <div class="stat-label">脂肪</div>
          <div class="stat-value" style="font-size:16px;color:var(--purple)">${sumF}<span class="stat-unit">/${t.fatG}g</span></div>
          <div class="progress-track" style="margin-top:5px"><div class="progress-fill purple" style="width:${Math.min(100, sumF / Math.max(1, t.fatG) * 100)}%"></div></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head" style="margin-bottom:6px">
        <h3 class="card-title">饮水追踪</h3>
        <span class="badge blue tabular">${(log.waterL || 0).toFixed(2)} / ${t.waterL} L</span>
      </div>
      <div class="progress-track" style="margin-bottom:10px">
        <div class="progress-fill blue" style="width:${Math.min(100, (log.waterL || 0) / Math.max(0.5, t.waterL) * 100)}%"></div>
      </div>
      <div class="btn-row">
        <button class="btn btn-secondary sm" type="button" data-water="0.25">+250ml</button>
        <button class="btn btn-secondary sm" type="button" data-water="0.5">+500ml</button>
        <button class="btn btn-ghost sm" type="button" data-water="-0.25">-250ml</button>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">食堂 / 外卖一键估算</h3>
        <button class="btn btn-primary sm" type="button" id="btn-custom-food">+ 手输餐食</button>
      </div>
      <div class="food-quick-grid">
        ${QUICK_FOOD_LIBRARY.map(f => `
          <button class="food-quick-btn" type="button" data-add-food="${f.id}">
            <span class="food-quick-name">${esc(f.name)}</span>
            <span class="food-quick-meta">${f.kcal} kcal · P${f.p} C${f.c} F${f.f}</span>
          </button>
        `).join('')}
      </div>
      <div class="dim" style="margin-top:10px">
        手掌估算诀窍：每餐瘦肉 ≈ 1个手掌心（25–30g蛋白） · 主食 ≈ 1–1.5拳头 · 蔬菜 ≥ 2拳头 · 外卖尽量去皮/少汤汁。
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3 class="card-title">今日已记餐食（${log.items.length}）</h3></div>
      ${log.items.length === 0 ? `<div class="chart-empty">点击上方常见食堂餐食即可秒记</div>` : log.items.map(item => `
        <div class="log-item">
          <div>
            <div style="font-weight:700;font-size:13px">${esc(item.name)}</div>
            <div class="dim tabular">${item.kcal} kcal · P ${item.p}g / C ${item.c}g / F ${item.f}g</div>
          </div>
          <button class="btn btn-ghost sm" type="button" data-del-food="${item.id}">删</button>
        </div>
      `).join('')}
    </div>
  `;

  $$('[data-water]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!state.nutritionLogs[today]) state.nutritionLogs[today] = { waterL: 0, items: [] };
      state.nutritionLogs[today].waterL = Math.max(0, Math.round((state.nutritionLogs[today].waterL + Number(btn.dataset.water)) * 100) / 100);
      persist();
      renderNutritionView();
    });
  });

  $$('[data-add-food]').forEach(btn => {
    btn.addEventListener('click', () => {
      const f = QUICK_FOOD_LIBRARY.find(x => x.id === btn.dataset.addFood);
      if (!f) return;
      if (!state.nutritionLogs[today]) state.nutritionLogs[today] = { waterL: 0, items: [] };
      state.nutritionLogs[today].items.push({ ...f, id: `fd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, ts: Date.now() });
      persist();
      renderNutritionView();
      showToast(`已记录：${f.name} (+${f.kcal} kcal)`);
    });
  });

  $$('[data-del-food]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!state.nutritionLogs[today]) return;
      state.nutritionLogs[today].items = state.nutritionLogs[today].items.filter(x => x.id !== btn.dataset.delFood);
      persist();
      renderNutritionView();
    });
  });

  $('#btn-custom-food')?.addEventListener('click', openCustomFoodModal);
}

// ==========================================
// 5. 体态数据、图表 & 照片对比视图 (Body & Photos)
// ==========================================
function renderBodyView() {
  const sortedMetrics = [...state.bodyMetrics].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const weightPoints = sortedMetrics.map(m => ({ label: formatShortDate(m.date), value: m.weightKg }));

  // 每周训练容量柱状图（最近6周）
  const { cycle } = getTodayContext();
  const startWk = Math.max(1, cycle.week - 5);
  const volBars = [];
  for (let w = startWk; w <= startWk + 5 && w <= 16; w++) {
    const wks = state.workouts.filter(x => x.week === w);
    const total = Math.round(wks.reduce((s, x) => s + (Number(x.totalVolume) || 0), 0) / 100) / 10; // t
    volBars.push({ label: `W${w}`, value: total });
  }

  // 力量进步曲线（深蹲 / 卧推 估算1RM）
  const squatPoints = [];
  const benchPoints = [];
  const pullupPoints = [];
  for (const w of state.workouts) {
    for (const e of (w.exercises || [])) {
      const done = (e.sets || []).filter(s => s.done);
      if (!done.length) continue;
      if (e.id === 'sq_main' && w.env === 'gym') {
        const best = Math.max(...done.map(s => estimate1RM(s.weight, parseInt(s.reps, 10) || 5)));
        if (best > 0) squatPoints.push({ label: formatShortDate(w.date), value: best });
      }
      if (e.id === 'bp_main' && w.env === 'gym') {
        const best = Math.max(...done.map(s => estimate1RM(s.weight, parseInt(s.reps, 10) || 5)));
        if (best > 0) benchPoints.push({ label: formatShortDate(w.date), value: best });
      }
      if (e.id === 'pu_main') {
        const best = Math.max(...done.map(s => parseInt(String(s.reps), 10) || 0));
        if (best > 0) pullupPoints.push({ label: formatShortDate(w.date), value: best });
      }
    }
  }

  // 照片过滤与默认对比选定
  const filteredPhotos = photoAngleFilter === 'all' ? photos : photos.filter(p => p.angle === photoAngleFilter);
  if (filteredPhotos.length >= 2) {
    if (!filteredPhotos.some(p => p.id === compareLeftId)) compareLeftId = filteredPhotos[filteredPhotos.length - 1].id;
    if (!filteredPhotos.some(p => p.id === compareRightId)) compareRightId = filteredPhotos[0].id;
  } else {
    compareLeftId = null;
    compareRightId = null;
  }
  const leftPhoto = filteredPhotos.find(p => p.id === compareLeftId);
  const rightPhoto = filteredPhotos.find(p => p.id === compareRightId);

  $('#view-body').innerHTML = `
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">记录体重 / 腰围 / 体脂</h3>
        <span class="badge accent">目标 ${state.profile.targetWeightKg} kg</span>
      </div>
      <div class="form-grid-3" style="margin-bottom:10px">
        <div class="field">
          <label>体重 (kg)</label>
          <input class="input tabular" id="metric-weight" type="number" step="0.1" value="${getLatestWeight().toFixed(1)}">
        </div>
        <div class="field">
          <label>腰围 (cm)</label>
          <input class="input tabular" id="metric-waist" type="number" step="0.5" placeholder="选填">
        </div>
        <div class="field">
          <label>体脂 (%)</label>
          <input class="input tabular" id="metric-bf" type="number" step="0.5" value="${state.profile.estBodyFatPct || ''}">
        </div>
      </div>
      <button class="btn btn-primary full sm" type="button" id="btn-save-metric">保存今日身体数据</button>
    </div>

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">体重变化趋势</h3>
        <span class="dim">${sortedMetrics.length} 条记录</span>
      </div>
      ${renderLineChartSVG({
        points: weightPoints,
        goalValue: state.profile.targetWeightKg,
        goalLabel: `目标 ${state.profile.targetWeightKg}kg`,
        unit: 'kg',
        color: '#00E59B'
      })}
    </div>

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">📸 体态对比照片</h3>
        <button class="btn btn-primary sm" type="button" id="btn-upload-photo">+ 添加照片</button>
      </div>
      <div class="preset-row" style="margin-bottom:10px">
        ${[
          ['all', '全部角度'],
          ['front', '正面'],
          ['side', '侧面'],
          ['back', '背部']
        ].map(([k, lbl]) => `<button class="chip ${photoAngleFilter === k ? 'active' : ''}" type="button" data-angle-filter="${k}">${lbl}</button>`).join('')}
      </div>

      ${leftPhoto && rightPhoto ? `
        <div class="seg-control" style="margin-bottom:10px">
          <button class="seg-btn ${photoCompareMode === 'slider' ? 'active' : ''}" type="button" data-cmp-mode="slider">滑动对比</button>
          <button class="seg-btn ${photoCompareMode === 'sbs' ? 'active' : ''}" type="button" data-cmp-mode="sbs">并排对比</button>
        </div>
        <div class="form-grid-2" style="margin-bottom:10px">
          <div class="field">
            <label>对比图 A（前期）</label>
            <select class="select" id="select-cmp-left">
              ${filteredPhotos.map(p => `<option value="${p.id}" ${p.id === compareLeftId ? 'selected' : ''}>${p.date} ${p.weightKg ? `· ${p.weightKg}kg` : ''}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>对比图 B（近期）</label>
            <select class="select" id="select-cmp-right">
              ${filteredPhotos.map(p => `<option value="${p.id}" ${p.id === compareRightId ? 'selected' : ''}>${p.date} ${p.weightKg ? `· ${p.weightKg}kg` : ''}</option>`).join('')}
            </select>
          </div>
        </div>
        ${photoCompareMode === 'slider' ? `
          <div id="compare-stage" class="compare-stage">
            <img src="${leftPhoto.dataUrl}" alt="前期对比图">
            <div id="compare-after-wrap" class="compare-after-wrap" style="clip-path: inset(0 0 0 ${sliderPct}%)">
              <img src="${rightPhoto.dataUrl}" alt="近期对比图">
            </div>
            <div id="compare-handle" class="compare-handle" style="left:${sliderPct}%"></div>
            <span class="compare-badge left">${leftPhoto.date}${leftPhoto.weightKg ? ` · ${leftPhoto.weightKg}kg` : ''}</span>
            <span class="compare-badge right">${rightPhoto.date}${rightPhoto.weightKg ? ` · ${rightPhoto.weightKg}kg` : ''}</span>
          </div>
        ` : `
          <div class="compare-side-by-side">
            <div class="compare-sbs-card">
              <img src="${leftPhoto.dataUrl}" alt="前期">
              <span class="compare-badge left">${leftPhoto.date}${leftPhoto.weightKg ? ` · ${leftPhoto.weightKg}kg` : ''}</span>
            </div>
            <div class="compare-sbs-card">
              <img src="${rightPhoto.dataUrl}" alt="近期">
              <span class="compare-badge right">${rightPhoto.date}${rightPhoto.weightKg ? ` · ${rightPhoto.weightKg}kg` : ''}</span>
            </div>
          </div>
        `}
      ` : `<div class="chart-empty" style="margin-bottom:10px">上传至少 2 张同角度体态照，即可开启<b>滑动对比 / 并排对比</b>！照片仅保存在你手机本地，隐私安全。</div>`}

      ${filteredPhotos.length ? `
        <div class="dim" style="margin:12px 0 6px">已保存照片（${filteredPhotos.length} 张）</div>
        <div class="photo-thumb-grid">
          ${filteredPhotos.map(p => `
            <div class="photo-thumb">
              <img src="${p.dataUrl}" alt="体态照">
              <button class="photo-thumb-del" type="button" data-del-photo="${p.id}" aria-label="删除照片">×</button>
              <div class="photo-thumb-meta">
                <div>${p.date}</div>
                <div>${p.angle === 'front' ? '正面' : p.angle === 'side' ? '侧面' : '背部'}${p.weightKg ? ` · ${p.weightKg}kg` : ''}</div>
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">每周力量训练容量（吨）</h3>
        <span class="dim">最近 6 周</span>
      </div>
      ${renderBarChartSVG({ bars: volBars, unit: 't', color: '#00E59B' })}
    </div>

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">深蹲估算 1RM 进步曲线</h3>
        <span class="dim">基准 ${estimate1RM(state.profile.benchmarks.squat5x5, 5)} kg</span>
      </div>
      ${renderLineChartSVG({ points: squatPoints, unit: 'kg', color: '#A78BFA', height: 145 })}
    </div>

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">引体向上单组最高次数</h3>
        <span class="badge orange">背部重点追踪</span>
      </div>
      ${renderLineChartSVG({ points: pullupPoints, goalValue: 12, goalLabel: '阶段目标 12次', unit: '次', color: '#FF6B35', height: 145 })}
    </div>
  `;

  // 保存身体数据
  $('#btn-save-metric')?.addEventListener('click', () => {
    const w = parseFloat($('#metric-weight').value);
    if (!w || w < 30 || w > 200) {
      showToast('请输入有效体重');
      return;
    }
    const waist = $('#metric-waist').value ? parseFloat($('#metric-waist').value) : null;
    const bf = $('#metric-bf').value ? parseFloat($('#metric-bf').value) : null;
    const today = getTodayStr();
    const existing = state.bodyMetrics.find(m => m.date === today);
    if (existing) {
      existing.weightKg = w;
      existing.waistCm = waist;
      existing.bodyFatPct = bf;
    } else {
      state.bodyMetrics.push({ id: `bm_${Date.now()}`, date: today, weightKg: w, waistCm: waist, bodyFatPct: bf, note: '' });
    }
    state.profile.currentWeightKg = w;
    if (bf) state.profile.estBodyFatPct = bf;
    persist();
    renderBodyView();
    showToast(`已记录今日体重 ${w.toFixed(1)} kg`);
  });

  $('#btn-upload-photo')?.addEventListener('click', openPhotoUploadModal);

  $$('[data-angle-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      photoAngleFilter = btn.dataset.angleFilter;
      renderBodyView();
    });
  });

  $$('[data-cmp-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      photoCompareMode = btn.dataset.cmpMode;
      renderBodyView();
    });
  });

  $('#select-cmp-left')?.addEventListener('change', (e) => { compareLeftId = e.target.value; renderBodyView(); });
  $('#select-cmp-right')?.addEventListener('change', (e) => { compareRightId = e.target.value; renderBodyView(); });

  $$('[data-del-photo]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('删除这张体态对比照？')) return;
      await deletePhoto(btn.dataset.delPhoto);
      photos = await listPhotos();
      renderBodyView();
      showToast('已删除照片');
    });
  });

  // 滑动对比拖拽交互
  const stage = $('#compare-stage');
  if (stage) {
    const updateSlider = (clientX) => {
      const rect = stage.getBoundingClientRect();
      const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      sliderPct = pct;
      const wrap = $('#compare-after-wrap');
      const handle = $('#compare-handle');
      if (wrap) wrap.style.clipPath = `inset(0 0 0 ${pct}%)`;
      if (handle) handle.style.left = `${pct}%`;
    };
    let dragging = false;
    stage.addEventListener('pointerdown', (e) => {
      dragging = true;
      stage.setPointerCapture(e.pointerId);
      updateSlider(e.clientX);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      updateSlider(e.clientX);
    });
    stage.addEventListener('pointerup', () => { dragging = false; });
    stage.addEventListener('pointercancel', () => { dragging = false; });
  }
}

// ==========================================
// 弹窗逻辑（场地切换 / 额外运动 / 手输餐食 / 照片上传 / 设置与备份）
// ==========================================
function openModal(title, html, onMount) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  $('#modal-backdrop').classList.remove('hidden');
  if (onMount) onMount($('#modal-body'));
}

function closeModal() {
  $('#modal-backdrop').classList.add('hidden');
}

function toggleEnvMode() {
  const { envInfo } = getTodayContext();
  const next = envInfo.env === 'home' ? 'gym' : 'home';
  state.profile.manualModeOverride = next;
  // 若另一场地已经有未完成草稿则保留并恢复，否则才切换为新场地预设（绝不丢失正在练的记录！）
  const nextKey = getDraftKey(selectedDayOfWeek, next);
  state.activeDraft = (state.draftsByKey && state.draftsByKey[nextKey]) || null;
  persist();
  renderCurrentView();
  showToast(`已切换为：${next === 'home' ? '居家小器械模式' : '学校健身房模式'}`);
}

// 编辑已保存的历史训练记录（可改日期/标题/时长/备注/每个动作与组数，自动重算总容量）
function openEditWorkoutModal(workoutId) {
  const target = state.workouts.find(w => w.id === workoutId);
  if (!target) return;
  const copy = JSON.parse(JSON.stringify(target));
  if (!Array.isArray(copy.exercises)) copy.exercises = [];

  const renderBody = () => {
    const html = `
      <div class="form-grid-2">
        <div class="field"><label>训练日期</label><input class="input" id="hw-date" type="date" value="${esc(copy.date)}"></div>
        <div class="field"><label>场地</label>
          <select class="select" id="hw-env">
            <option value="gym" ${copy.env === 'gym' ? 'selected' : ''}>🏋️ 健身房</option>
            <option value="home" ${copy.env === 'home' ? 'selected' : ''}>🏠 居家</option>
          </select>
        </div>
      </div>
      <div class="form-grid-2">
        <div class="field"><label>训练标题</label><input class="input" id="hw-title" value="${esc(copy.title)}"></div>
        <div class="field"><label>时长(分钟)</label><input class="input tabular" id="hw-dur" type="number" min="1" max="360" value="${copy.durationMin || 60}"></div>
      </div>
      <div class="field"><label>备注</label><textarea class="textarea" id="hw-note" rows="2">${esc(copy.note || '')}</textarea></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px">
        <strong style="font-size:13px">动作明细（${copy.exercises.length} 项）</strong>
        <button class="btn btn-secondary sm" type="button" id="hw-add-ex">+ 添加动作</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${copy.exercises.map((ex, eIdx) => `
          <div class="ex-card" style="padding:10px">
            <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px">
              <input class="input" style="padding:6px 8px;font-size:13px;font-weight:700" data-hw-exname="${eIdx}" value="${esc(ex.name)}" placeholder="动作名称">
              <button class="ex-tool-btn danger" type="button" data-hw-delex="${eIdx}" title="删除动作">×</button>
            </div>
            <div class="set-header" style="grid-template-columns:24px 1fr 1fr 48px 34px">
              <span>#</span><span>重量</span><span>次数</span><span>RPE</span><span>完</span>
            </div>
            ${(ex.sets || []).map((s, sIdx) => `
              <div class="set-row ${s.done ? 'done' : ''}" style="grid-template-columns:24px 1fr 1fr 48px 34px;margin-top:4px">
                <span class="set-num">${sIdx + 1}</span>
                <input class="set-input" type="number" inputmode="decimal" step="0.5" data-hw-f="${eIdx}-${sIdx}-weight" value="${esc(s.weight)}">
                <input class="set-input" type="text" data-hw-f="${eIdx}-${sIdx}-reps" value="${esc(s.reps)}">
                <input class="set-input" type="number" inputmode="decimal" step="0.5" data-hw-f="${eIdx}-${sIdx}-rpe" value="${esc(s.rpe)}">
                <button class="set-check" style="width:32px;height:30px;font-size:13px" type="button" data-hw-done="${eIdx}-${sIdx}">${s.done ? '✓' : '○'}</button>
              </div>
            `).join('')}
            <div style="display:flex;gap:6px;margin-top:6px">
              <button class="btn btn-ghost sm" type="button" data-hw-addset="${eIdx}">+ 加一组</button>
              ${(ex.sets || []).length > 1 ? `<button class="btn btn-ghost sm" type="button" data-hw-remset="${eIdx}">- 删一组</button>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
      <button class="btn btn-primary full" type="button" id="hw-save">保存修改并重算容量</button>
    `;

    openModal('编辑历史训练记录', html, (body) => {
      const syncMeta = () => {
        copy.date = body.querySelector('#hw-date').value || copy.date;
        copy.env = body.querySelector('#hw-env').value || copy.env;
        copy.title = body.querySelector('#hw-title').value.trim() || copy.title;
        copy.durationMin = Math.max(1, Number(body.querySelector('#hw-dur').value) || 60);
        copy.note = body.querySelector('#hw-note').value;
      };
      body.querySelector('#hw-date').addEventListener('change', syncMeta);
      body.querySelector('#hw-env').addEventListener('change', syncMeta);
      body.querySelector('#hw-title').addEventListener('input', syncMeta);
      body.querySelector('#hw-dur').addEventListener('input', syncMeta);
      body.querySelector('#hw-note').addEventListener('input', syncMeta);

      body.querySelectorAll('[data-hw-exname]').forEach(inp => {
        inp.addEventListener('input', () => {
          copy.exercises[Number(inp.dataset.hwExname)].name = inp.value;
        });
      });
      body.querySelectorAll('[data-hw-f]').forEach(inp => {
        inp.addEventListener('input', () => {
          const [eIdx, sIdx, field] = inp.dataset.hwF.split('-');
          copy.exercises[Number(eIdx)].sets[Number(sIdx)][field] = inp.value;
        });
      });
      body.querySelectorAll('[data-hw-done]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncMeta();
          const [eIdx, sIdx] = btn.dataset.hwDone.split('-').map(Number);
          const s = copy.exercises[eIdx].sets[sIdx];
          s.done = !s.done;
          renderBody();
        });
      });
      body.querySelectorAll('[data-hw-addset]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncMeta();
          const ex = copy.exercises[Number(btn.dataset.hwAddset)];
          const last = ex.sets[ex.sets.length - 1] || { weight: '', reps: '10', rpe: '8' };
          ex.sets.push({ weight: last.weight, reps: last.reps, rpe: last.rpe, done: true });
          renderBody();
        });
      });
      body.querySelectorAll('[data-hw-remset]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncMeta();
          const ex = copy.exercises[Number(btn.dataset.hwRemset)];
          if (ex.sets.length > 1) ex.sets.pop();
          renderBody();
        });
      });
      body.querySelectorAll('[data-hw-delex]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncMeta();
          copy.exercises.splice(Number(btn.dataset.hwDelex), 1);
          renderBody();
        });
      });
      body.querySelector('#hw-add-ex').addEventListener('click', () => {
        syncMeta();
        copy.exercises.push({
          id: `hw_${Date.now()}`,
          category: 'accessory',
          name: '新增动作',
          sets: [{ weight: '', reps: '10', rpe: '8', done: true }]
        });
        renderBody();
      });
      body.querySelector('#hw-save').addEventListener('click', () => {
        syncMeta();
        let totalVol = 0;
        for (const ex of copy.exercises) {
          for (const s of (ex.sets || [])) {
            const w = Number(s.weight) || 0;
            const r = parseInt(String(s.reps), 10) || 0;
            if (s.done && w > 0 && r > 0) totalVol += w * r;
          }
        }
        copy.totalVolume = Math.round(totalVol);
        copy.dayOfWeek = getWeekdayMon1(copy.date);
        const cyc = getCycleWeekForDate(copy.date, state.profile);
        copy.week = cyc.week;
        const idx = state.workouts.findIndex(w => w.id === workoutId);
        if (idx >= 0) state.workouts[idx] = copy;
        persist();
        closeModal();
        renderPlanView();
        showToast(`已更新记录！新容量 ${copy.totalVolume} kg`);
      });
    });
  };
  renderBody();
}

// 清理已被对应完成记录覆盖的陈旧残留草稿
function pruneCompletedStaleDrafts() {
  let changed = false;
  const isCompletedDraft = (d) => {
    if (!d) return false;
    return state.workouts.some(
      w => w.date === d.date && w.code === d.code && (w.completedAt || 0) >= (d.startedAt || 0)
    );
  };
  if (state.draftsByKey) {
    for (const k of Object.keys(state.draftsByKey)) {
      if (isCompletedDraft(state.draftsByKey[k])) {
        delete state.draftsByKey[k];
        changed = true;
      }
    }
  }
  if (state.activeDraft && isCompletedDraft(state.activeDraft)) {
    state.activeDraft = null;
    changed = true;
  }
  if (changed) persist(true);
}

// 编辑当前训练课里的动作
function openExerciseEditorModal(draft, exIdx) {
  const isNew = exIdx < 0;
  const ex = isNew ? {
    name: '',
    equip: draft.env === 'home' ? '10kg哑铃/弹力带' : '杠铃/哑铃',
    category: 'accessory',
    restSec: 90,
    cue: '控制离心，顶峰停顿1秒',
    sets: [{ weight: '', reps: '10', rpe: '8' }, { weight: '', reps: '10', rpe: '8' }, { weight: '', reps: '10', rpe: '8' }]
  } : draft.exercises[exIdx];
  const firstSet = ex.sets?.[0] || { weight: '', reps: '10', rpe: '8' };

  openModal(isNew ? '添加动作到当前训练' : '编辑动作', `
    <div class="field"><label>动作名称</label><input class="input" id="ed-name" placeholder="例如：哑铃侧平举 / 弹力带弯举" value="${esc(ex.name)}"></div>
    <div class="form-grid-2">
      <div class="field"><label>器械</label><input class="input" id="ed-equip" value="${esc(ex.equip || '')}"></div>
      <div class="field">
        <label>分类</label>
        <select class="select" id="ed-cat">
          <option value="main" ${ex.category === 'main' ? 'selected' : ''}>主项力量</option>
          <option value="back_priority" ${ex.category === 'back_priority' ? 'selected' : ''}>背部强化</option>
          <option value="power" ${ex.category === 'power' ? 'selected' : ''}>爆发力</option>
          <option value="accessory" ${ex.category === 'accessory' ? 'selected' : ''}>辅助动作</option>
          <option value="core" ${ex.category === 'core' ? 'selected' : ''}>核心</option>
          <option value="cardio" ${ex.category === 'cardio' ? 'selected' : ''}>心肺体能</option>
          <option value="mobility" ${ex.category === 'mobility' ? 'selected' : ''}>拉伸恢复</option>
        </select>
      </div>
    </div>
    ${isNew ? `
      <div class="form-grid-3">
        <div class="field"><label>组数</label><input class="input tabular" id="ed-sets" type="number" min="1" max="8" value="3"></div>
        <div class="field"><label>次数/时长</label><input class="input" id="ed-reps" value="10-12"></div>
        <div class="field"><label>重量(kg)</label><input class="input tabular" id="ed-weight" type="number" step="0.5" placeholder="选填"></div>
      </div>
    ` : ''}
    <div class="form-grid-2">
      <div class="field"><label>组间休息(秒)</label><input class="input tabular" id="ed-rest" type="number" min="0" max="300" value="${ex.restSec ?? 90}"></div>
      ${isNew ? `<div class="field"><label>目标 RPE</label><input class="input tabular" id="ed-rpe" value="${esc(firstSet.rpe || '8')}"></div>` : ''}
    </div>
    <div class="field"><label>动作要领 / 备注</label><textarea class="textarea" id="ed-cue" rows="2">${esc(ex.cue || '')}</textarea></div>
    <button class="btn btn-primary full" type="button" id="btn-save-ex-edit">${isNew ? '+ 添加并保存' : '保存修改'}</button>
  `, (body) => {
    body.querySelector('#btn-save-ex-edit').addEventListener('click', () => {
      const name = body.querySelector('#ed-name').value.trim();
      if (!name) {
        showToast('请输入动作名称');
        return;
      }
      const equip = body.querySelector('#ed-equip').value.trim() || '徒手';
      const category = body.querySelector('#ed-cat').value || 'accessory';
      const restSec = Math.max(0, Math.min(300, Number(body.querySelector('#ed-rest').value) || 0));
      const cue = body.querySelector('#ed-cue').value.trim() || '保持动作控制与呼吸';
      if (isNew) {
        const setCount = Math.max(1, Math.min(8, Number(body.querySelector('#ed-sets').value) || 3));
        const reps = body.querySelector('#ed-reps').value.trim() || '10';
        const weight = body.querySelector('#ed-weight').value;
        const rpe = body.querySelector('#ed-rpe').value.trim() || '8';
        draft.exercises.push({
          id: `custom_${Date.now()}`,
          category,
          name,
          equip,
          cue,
          restSec,
          fixedNote: '自定义',
          sets: Array.from({ length: setCount }, () => ({ weight, reps, rpe, done: false }))
        });
      } else {
        ex.name = name;
        ex.equip = equip;
        ex.category = category;
        ex.restSec = restSec;
        ex.cue = cue;
      }
      draft.edited = true;
      draft.isCustom = true;
      syncDraftToStore(draft);
      closeModal();
      renderWorkoutView();
      showToast(isNew ? `已添加：${name}` : `已更新：${name}`);
    });
  });
}

// AI 自然语言实时增删改当前训练课表
function openAIModifyWorkoutModal(draft, env, weekNum) {
  openModal('🤖 DeepSeek AI 实时改动作', `
    <div class="dim">直接说出你想怎么调整今天的课表，AI 会保留你已经打卡完成的组数，只改动你需要调整的部分：</div>
    <div class="preset-row">
      <button class="chip" type="button" data-ai-quick="帮我再加一个二头弯举 3×12">加二头弯举</button>
      <button class="chip" type="button" data-ai-quick="删掉最后一个动作，整体缩短到40分钟内">精简时长</button>
      <button class="chip" type="button" data-ai-quick="把所有组间休息改成60秒提高燃脂密度">休60s燃脂</button>
      <button class="chip" type="button" data-ai-quick="再加一个背部强化动作 3×15">加练背部</button>
    </div>
    <div class="field">
      <label>你的修改指令</label>
      <textarea class="textarea" id="ai-mod-inst" rows="3" placeholder="例如：把跳箱换成原地纵跳，再加一个侧平举 3×15，每组休息60秒"></textarea>
    </div>
    <div id="ai-mod-status" class="dim"></div>
    <button class="btn btn-primary full" type="button" id="btn-run-ai-mod">立即让 AI 调整课表</button>
  `, (body) => {
    body.querySelectorAll('[data-ai-quick]').forEach(btn => {
      btn.addEventListener('click', () => {
        body.querySelector('#ai-mod-inst').value = btn.dataset.aiQuick;
      });
    });
    body.querySelector('#btn-run-ai-mod').addEventListener('click', async () => {
      const apiKey = getSavedApiKey();
      const statusEl = body.querySelector('#ai-mod-status');
      const runBtn = body.querySelector('#btn-run-ai-mod');
      if (!apiKey) {
        statusEl.innerHTML = `<span style="color:var(--orange)">请先在右上角 ⚙ 设置填写 DeepSeek API Key（仅保存在本机）。</span>`;
        return;
      }
      const inst = body.querySelector('#ai-mod-inst').value.trim();
      if (!inst) {
        showToast('请先输入你的修改要求');
        return;
      }
      runBtn.disabled = true;
      runBtn.textContent = 'AI 修改中…';
      statusEl.textContent = '正在结合当前场地与已完成组数生成修改…';
      try {
        const aiCfg = state.profile.aiConfig || DEFAULT_PROFILE.aiConfig;
        const mod = await requestDeepSeekModifyWorkout({
          apiKey,
          baseUrl: aiCfg.baseUrl,
          model: aiCfg.model,
          currentWorkout: draft,
          instruction: inst,
          env,
          profile: state.profile,
          weekNum
        });
        mergeModifiedExercisesIntoDraft(draft, mod);
        syncDraftToStore(draft);
        closeModal();
        renderWorkoutView();
        showToast(`AI 已更新：${mod.changeSummary}`, 3600);
      } catch (err) {
        statusEl.innerHTML = `<span style="color:var(--danger)">${esc(err?.message || '调用失败，请重试')}</span>`;
        runBtn.disabled = false;
        runBtn.textContent = '立即让 AI 调整课表';
      }
    });
  });
}

function openExtraSportModal() {
  let selType = EXTRA_SPORT_PRESETS[0].id;
  openModal('记录额外运动（篮球 / 羽毛球 / 跑步）', `
    <div class="preset-row" id="sport-presets">
      ${EXTRA_SPORT_PRESETS.map(p => `<button class="chip ${p.id === selType ? 'active' : ''}" type="button" data-sport-type="${p.id}">${p.icon} ${p.name}</button>`).join('')}
    </div>
    <div class="form-grid-2">
      <div class="field">
        <label>日期</label>
        <input class="input" id="sport-date" type="date" value="${getTodayStr()}">
      </div>
      <div class="field">
        <label>时长（分钟）</label>
        <input class="input tabular" id="sport-min" type="number" min="10" max="240" value="60">
      </div>
    </div>
    <div class="field">
      <label>备注（可选）</label>
      <input class="input" id="sport-note" placeholder="如：全场5v5强度很高">
    </div>
    <div id="sport-tip" class="alert-banner info">${esc(EXTRA_SPORT_PRESETS[0].tip)}</div>
    <button class="btn btn-primary full" type="button" id="btn-save-sport">保存运动并计算消耗</button>
  `, (body) => {
    body.querySelectorAll('[data-sport-type]').forEach(btn => {
      btn.addEventListener('click', () => {
        selType = btn.dataset.sportType;
        body.querySelectorAll('[data-sport-type]').forEach(b => b.classList.toggle('active', b.dataset.sportType === selType));
        const p = EXTRA_SPORT_PRESETS.find(x => x.id === selType);
        if (p) body.querySelector('#sport-tip').textContent = p.tip;
      });
    });
    body.querySelector('#btn-save-sport').addEventListener('click', () => {
      const p = EXTRA_SPORT_PRESETS.find(x => x.id === selType) || EXTRA_SPORT_PRESETS[0];
      const minutes = Math.max(10, Number(body.querySelector('#sport-min').value) || 60);
      const estKcal = Math.round((p.kcalPerHour * minutes) / 60);
      state.extraSports.push({
        id: `sp_${Date.now()}`,
        date: body.querySelector('#sport-date').value || getTodayStr(),
        typeId: p.id,
        name: p.name,
        icon: p.icon,
        minutes,
        estKcal,
        lowerImpact: p.lowerImpact,
        note: body.querySelector('#sport-note').value.trim()
      });
      persist();
      closeModal();
      renderCurrentView();
      showToast(`已记录 ${p.name} ${minutes}分钟（约 ${estKcal} kcal）`);
    });
  });
}

function openCustomFoodModal() {
  openModal('手输食堂 / 外卖餐食', `
    <div class="field"><label>餐食名称</label><input class="input" id="cf-name" placeholder="例如：食堂隆江猪脚饭（去肥少饭）"></div>
    <div class="form-grid-2">
      <div class="field"><label>热量 (kcal)</label><input class="input tabular" id="cf-kcal" type="number" placeholder="600"></div>
      <div class="field"><label>蛋白质 (g)</label><input class="input tabular" id="cf-p" type="number" placeholder="32"></div>
    </div>
    <div class="form-grid-2">
      <div class="field"><label>碳水 (g)</label><input class="input tabular" id="cf-c" type="number" placeholder="65"></div>
      <div class="field"><label>脂肪 (g)</label><input class="input tabular" id="cf-f" type="number" placeholder="20"></div>
    </div>
    <button class="btn btn-primary full" type="button" id="btn-save-cf">添加到今日饮食</button>
  `, (body) => {
    body.querySelector('#btn-save-cf').addEventListener('click', () => {
      const name = body.querySelector('#cf-name').value.trim() || '自定义餐食';
      const kcal = Number(body.querySelector('#cf-kcal').value) || 0;
      const p = Number(body.querySelector('#cf-p').value) || 0;
      const c = Number(body.querySelector('#cf-c').value) || 0;
      const f = Number(body.querySelector('#cf-f').value) || 0;
      if (kcal <= 0) {
        showToast('请输入热量数值');
        return;
      }
      const today = getTodayStr();
      if (!state.nutritionLogs[today]) state.nutritionLogs[today] = { waterL: 0, items: [] };
      state.nutritionLogs[today].items.push({ id: `fd_${Date.now()}`, name, kcal, p, c, f, ts: Date.now() });
      persist();
      closeModal();
      renderNutritionView();
      showToast(`已记录：${name}`);
    });
  });
}

function openPhotoUploadModal() {
  openModal('上传体态对比照片（本地加密隐私）', `
    <div class="field">
      <label>选择照片或直接拍照</label>
      <input class="input" id="ph-file" type="file" accept="image/*">
    </div>
    <div class="form-grid-2">
      <div class="field">
        <label>拍摄角度</label>
        <select class="select" id="ph-angle">
          <option value="front">正面</option>
          <option value="side">侧面</option>
          <option value="back">背部（重点对比！）</option>
        </select>
      </div>
      <div class="field">
        <label>当日体重 (kg)</label>
        <input class="input tabular" id="ph-weight" type="number" step="0.1" value="${getLatestWeight().toFixed(1)}">
      </div>
    </div>
    <div class="field">
      <label>拍摄日期</label>
      <input class="input" id="ph-date" type="date" value="${getTodayStr()}">
    </div>
    <button class="btn btn-primary full" type="button" id="btn-save-photo">压缩并保存到本地</button>
  `, (body) => {
    body.querySelector('#btn-save-photo').addEventListener('click', async () => {
      const file = body.querySelector('#ph-file').files?.[0];
      if (!file) {
        showToast('请先选择一张照片');
        return;
      }
      try {
        const dataUrl = await compressImageFile(file, 1080, 0.8);
        const photoObj = {
          id: `ph_${Date.now()}`,
          date: body.querySelector('#ph-date').value || getTodayStr(),
          angle: body.querySelector('#ph-angle').value,
          weightKg: parseFloat(body.querySelector('#ph-weight').value) || null,
          dataUrl,
          createdAt: Date.now()
        };
        await addPhoto(photoObj);
        photos = await listPhotos();
        closeModal();
        renderBodyView();
        showToast('照片已安全保存到本地');
      } catch (e) {
        console.error(e);
        showToast('图片处理失败，请重试');
      }
    });
  });
}

function openSettingsModal() {
  const p = state.profile;
  const meta = calcMetabolism(p);
  openModal('个人设置、声音与数据备份', `
    <div class="card" style="padding:12px">
      <div class="card-kicker" style="margin-bottom:8px">场地切换与寒暑假日程</div>
      <div class="field" style="margin-bottom:8px">
        <label>当前场地覆盖规则</label>
        <select class="select" id="set-env-override">
          <option value="" ${!p.manualModeOverride ? 'selected' : ''}>按寒暑假日期自动切换（推荐）</option>
          <option value="gym" ${p.manualModeOverride === 'gym' ? 'selected' : ''}>锁定：学校健身房模式</option>
          <option value="home" ${p.manualModeOverride === 'home' ? 'selected' : ''}>锁定：寒假居家小器械模式</option>
        </select>
      </div>
      <div class="form-grid-2">
        <div class="field"><label>寒假开始（切居家）</label><input class="input" id="set-break-start" type="date" value="${p.winterBreakStart}"></div>
        <div class="field"><label>开学日期（切健身房）</label><input class="input" id="set-break-end" type="date" value="${p.winterBreakEnd}"></div>
      </div>
    </div>

    <div class="card" style="padding:12px">
      <div class="card-kicker orange" style="margin-bottom:8px">力量基准与减脂目标</div>
      <div class="form-grid-3" style="margin-bottom:8px">
        <div class="field"><label>深蹲5×5</label><input class="input tabular" id="set-sq" type="number" value="${p.benchmarks.squat5x5}"></div>
        <div class="field"><label>卧推5×5</label><input class="input tabular" id="set-bp" type="number" value="${p.benchmarks.bench5x5}"></div>
        <div class="field"><label>引体次数</label><input class="input tabular" id="set-pu" type="number" value="${p.benchmarks.pullupMax}"></div>
      </div>
      <div class="form-grid-2" style="margin-bottom:8px">
        <div class="field"><label>目标体重 (kg)</label><input class="input tabular" id="set-target-w" type="number" step="0.5" value="${p.targetWeightKg}"></div>
        <div class="field"><label>每日热量 (kcal)</label><input class="input tabular" id="set-kcal" type="number" value="${p.nutritionTargets.calories}"></div>
      </div>
      <div class="form-grid-3">
        <div class="field"><label>蛋白(g)</label><input class="input tabular" id="set-pro" type="number" value="${p.nutritionTargets.proteinG}"></div>
        <div class="field"><label>碳水(g)</label><input class="input tabular" id="set-carb" type="number" value="${p.nutritionTargets.carbsG}"></div>
        <div class="field"><label>脂肪(g)</label><input class="input tabular" id="set-fat" type="number" value="${p.nutritionTargets.fatG}"></div>
      </div>
      <div class="dim" style="margin-top:6px">估算 BMR ≈ ${meta.bmr} kcal · TDEE ≈ ${meta.tdee} kcal · 推荐减脂摄入 ≈ ${meta.cutCalories} kcal</div>
    </div>

    <div class="card" style="padding:12px">
      <div class="card-kicker blue" style="margin-bottom:6px">界面主题、提示音与强震动</div>
      <div class="field" style="margin-bottom:8px">
        <label>外观主题</label>
        <select class="select" id="set-theme">
          <option value="dark" ${(p.settings.theme || 'dark') === 'dark' ? 'selected' : ''}>深色运动风（默认）</option>
          <option value="light" ${p.settings.theme === 'light' ? 'selected' : ''}>浅色极简风</option>
          <option value="system" ${p.settings.theme === 'system' ? 'selected' : ''}>跟随手机系统自动切换</option>
        </select>
      </div>
      <div class="field" style="margin-bottom:8px">
        <label>休息结束提示音风格</label>
        <select class="select" id="set-sound-type">
          ${SOUND_PRESETS.map(sp => `<option value="${sp.id}" ${(p.settings.soundType || 'siren') === sp.id ? 'selected' : ''}>${sp.name}</option>`).join('')}
        </select>
      </div>
      <div class="field" style="margin-bottom:8px">
        <label>提示音音量增强：<b id="set-vol-label">${Math.round((p.settings.soundVolume ?? 1.2) * 100)}%</b>（100% 以上为穿透增强档）</label>
        <input id="set-sound-vol" type="range" min="0.5" max="2.0" step="0.1" value="${p.settings.soundVolume ?? 1.2}" style="width:100%">
      </div>
      <div class="field" id="wrap-voice-text" style="margin-bottom:8px;display:${(p.settings.soundType || 'siren') === 'voice' ? 'flex' : 'none'}">
        <label>语音喊话台词（手机语音合成大声喊出）</label>
        <input class="input" id="set-voice-text" type="text" placeholder="例如：时间到！起来干下一组！" value="${esc(p.settings.voiceText || '时间到！别歇了，起来干下一组！')}">
      </div>
      <div class="field" id="wrap-custom-audio" style="margin-bottom:8px;display:${(p.settings.soundType || 'siren') === 'custom' ? 'flex' : 'none'}">
        <label>上传自定义提示音（MP3 / WAV / M4A，仅存本机）</label>
        <input class="input" id="set-custom-audio" type="file" accept="audio/*">
        <div class="dim" id="custom-audio-status" style="margin-top:4px">
          ${p.settings.customSoundName ? `已上传：<b>${esc(p.settings.customSoundName)}</b>` : '尚未上传（支持任意剪辑好的喊话音频）'}
        </div>
        ${p.settings.customSoundName ? `<button class="btn btn-ghost sm" type="button" id="btn-del-custom-audio" style="align-self:flex-start;margin-top:4px">清除自定义音频</button>` : ''}
      </div>
      <div class="switch-row">
        <span>启用 3-2-1 倒计时与完成提示音</span>
        <input id="set-sound" type="checkbox" ${p.settings.soundEnabled ? 'checked' : ''}>
      </div>
      <div class="switch-row">
        <span>勾选完成组后自动启动倒计时</span>
        <input id="set-autotimer" type="checkbox" ${p.settings.autoStartTimer ? 'checked' : ''}>
      </div>
      <div class="switch-row">
        <span>到点强力三连震动反馈</span>
        <input id="set-vibrate" type="checkbox" ${p.settings.vibrateEnabled ? 'checked' : ''}>
      </div>
      <button class="btn btn-secondary full sm" type="button" id="btn-test-beep" style="margin-top:8px">🔊 试听所选提示音 + 测试强震动</button>
    </div>

    <div class="card" style="padding:12px">
      <div class="card-kicker purple" style="margin-bottom:6px">DeepSeek AI 教练（可选，Key 仅存本机）</div>
      <div class="field" style="margin-bottom:8px">
        <label>DeepSeek API Key（不上传 GitHub，不随备份导出）</label>
        <input class="input" id="set-ai-key" type="password" placeholder="sk-..." value="${esc(getSavedApiKey())}">
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label>API Base URL</label>
          <input class="input" id="set-ai-base" type="text" value="${esc((p.aiConfig && p.aiConfig.baseUrl) || 'https://api.deepseek.com')}">
        </div>
        <div class="field">
          <label>模型名</label>
          <input class="input" id="set-ai-model" type="text" value="${esc((p.aiConfig && p.aiConfig.model) || 'deepseek-chat')}">
        </div>
      </div>
      <div class="dim" style="margin-top:6px">填写后即可在「今日」用自然语言描述状态让 AI 动态排课；留空仍可使用离线本地智能调度。</div>
    </div>

    <button class="btn btn-primary full" type="button" id="btn-save-settings">保存全部设置</button>

    <div class="card" style="padding:12px">
      <div class="card-kicker purple" style="margin-bottom:8px">数据导出 / 导入备份</div>
      <div class="btn-row" style="margin-bottom:8px">
        <button class="btn btn-secondary sm" type="button" id="btn-export-json">导出 JSON 备份</button>
        <button class="btn btn-secondary sm" type="button" id="btn-export-csv">导出 CSV 明细</button>
      </div>
      <div class="field" style="margin-bottom:8px">
        <label>从 JSON 文件恢复数据</label>
        <input class="input" id="input-import-json" type="file" accept="application/json,.json">
      </div>
      <button class="btn btn-secondary full sm" type="button" id="btn-import-paste-json" style="margin-bottom:8px">📋 直接粘贴 JSON 文本恢复</button>
      <button class="btn btn-danger full sm" type="button" id="btn-reset-all">清空本地数据并恢复初始预设</button>
    </div>
  `, (body) => {
    const typeSel = body.querySelector('#set-sound-type');
    const volSlider = body.querySelector('#set-sound-vol');
    const volLabel = body.querySelector('#set-vol-label');
    const voiceWrap = body.querySelector('#wrap-voice-text');
    const customWrap = body.querySelector('#wrap-custom-audio');

    typeSel.addEventListener('change', () => {
      voiceWrap.style.display = typeSel.value === 'voice' ? 'flex' : 'none';
      customWrap.style.display = typeSel.value === 'custom' ? 'flex' : 'none';
    });
    volSlider.addEventListener('input', () => {
      volLabel.textContent = `${Math.round(Number(volSlider.value) * 100)}%`;
    });

    const audioFileInput = body.querySelector('#set-custom-audio');
    audioFileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 6 * 1024 * 1024) {
        showToast('音频文件建议不超过 6MB');
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          customSoundDataUrl = reader.result;
          await saveCustomSound({ name: file.name, dataUrl: customSoundDataUrl });
          p.settings.customSoundName = file.name;
          persist();
          const st = body.querySelector('#custom-audio-status');
          if (st) st.innerHTML = `已上传：<b>${esc(file.name)}</b>`;
          showToast(`已保存自定义音频：${file.name}`);
        } catch (err) {
          console.error(err);
          showToast('音频保存失败，请换一个较小的文件');
        }
      };
      reader.readAsDataURL(file);
    });

    body.querySelector('#btn-del-custom-audio')?.addEventListener('click', async () => {
      await deleteCustomSound();
      customSoundDataUrl = null;
      p.settings.customSoundName = '';
      persist();
      const st = body.querySelector('#custom-audio-status');
      if (st) st.textContent = '已清除自定义音频';
      showToast('已清除自定义音频');
    });

    body.querySelector('#btn-test-beep').addEventListener('click', () => {
      unlockAudio();
      playRestComplete({
        volume: Number(volSlider.value) || 1.2,
        vibrate: true,
        soundType: typeSel.value || 'siren',
        voiceText: body.querySelector('#set-voice-text')?.value.trim() || '时间到！别歇了，起来干下一组！',
        customAudioDataUrl
      });
    });

    body.querySelector('#btn-save-settings').addEventListener('click', () => {
      const ov = body.querySelector('#set-env-override').value;
      p.manualModeOverride = ov === '' ? null : ov;
      p.winterBreakStart = body.querySelector('#set-break-start').value || p.winterBreakStart;
      p.winterBreakEnd = body.querySelector('#set-break-end').value || p.winterBreakEnd;
      p.benchmarks.squat5x5 = Number(body.querySelector('#set-sq').value) || p.benchmarks.squat5x5;
      p.benchmarks.bench5x5 = Number(body.querySelector('#set-bp').value) || p.benchmarks.bench5x5;
      p.benchmarks.pullupMax = Number(body.querySelector('#set-pu').value) || p.benchmarks.pullupMax;
      p.targetWeightKg = Number(body.querySelector('#set-target-w').value) || p.targetWeightKg;
      p.nutritionTargets.calories = Number(body.querySelector('#set-kcal').value) || p.nutritionTargets.calories;
      p.nutritionTargets.proteinG = Number(body.querySelector('#set-pro').value) || p.nutritionTargets.proteinG;
      p.nutritionTargets.carbsG = Number(body.querySelector('#set-carb').value) || p.nutritionTargets.carbsG;
      p.nutritionTargets.fatG = Number(body.querySelector('#set-fat').value) || p.nutritionTargets.fatG;
      p.settings.theme = body.querySelector('#set-theme').value || 'dark';
      p.settings.soundType = typeSel.value || 'siren';
      p.settings.soundVolume = Number(volSlider.value) || 1.2;
      p.settings.voiceText = body.querySelector('#set-voice-text')?.value.trim() || '时间到！别歇了，起来干下一组！';
      p.settings.soundEnabled = body.querySelector('#set-sound').checked;
      p.settings.autoStartTimer = body.querySelector('#set-autotimer').checked;
      p.settings.vibrateEnabled = body.querySelector('#set-vibrate').checked;
      if (!p.aiConfig) p.aiConfig = { ...DEFAULT_PROFILE.aiConfig };
      p.aiConfig.baseUrl = body.querySelector('#set-ai-base').value.trim() || 'https://api.deepseek.com';
      p.aiConfig.model = body.querySelector('#set-ai-model').value.trim() || 'deepseek-chat';
      setSavedApiKey(body.querySelector('#set-ai-key').value);
      // 保留已有训练进度与自定义动作草稿，仅清空未开始编辑的默认草稿以便刷新推荐重量
      if (state.activeDraft && !hasDraftProgress(state.activeDraft)) {
        if (state.draftsByKey) delete state.draftsByKey[getDraftKey(state.activeDraft.dayOfWeek, state.activeDraft.env)];
        state.activeDraft = null;
      }
      persist();
      applyTheme(p.settings.theme);
      closeModal();
      renderCurrentView();
      showToast('设置已保存');
    });

    body.querySelector('#btn-export-json').addEventListener('click', () => {
      openExportBackupModal();
    });

    body.querySelector('#btn-export-csv').addEventListener('click', () => {
      exportWorkoutsCSV(state);
      showToast('浏览器模式已下载到「Download / 下载」文件夹');
    });

    body.querySelector('#input-import-json').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        importBackupText(text);
      } catch (err) {
        console.error(err);
        showToast('导入失败：JSON 文件格式不正确');
      }
    });

    const pasteBtn = body.querySelector('#btn-import-paste-json');
    pasteBtn?.addEventListener('click', () => {
      openPasteImportModal();
    });

    body.querySelector('#btn-reset-all').addEventListener('click', () => {
      if (!confirm('确定清空所有训练、饮食、体重记录并恢复默认预设？（照片不会自动清空）')) return;
      state = createInitialState();
      persist();
      closeModal();
      renderCurrentView();
      showToast('已恢复初始预设');
    });
  });
}

function importBackupText(text) {
  const parsed = JSON.parse(text);
  const imported = parsed.data || parsed;
  if (!imported.profile || !Array.isArray(imported.workouts)) {
    throw new Error('格式无效');
  }
  state = { ...createInitialState(), ...imported };
  persist();
  closeModal();
  renderCurrentView();
  showToast('备份数据已成功恢复！');
}

function openExportBackupModal() {
  const jsonStr = buildBackupJSONString(state);
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const canShare = !!(navigator.share);
  openModal('导出 JSON 备份', `
    <div class="alert-banner info">
      <div>
        ${isNative
          ? '检测到你正在使用<b>安卓 App</b>：系统会拦截普通网页下载，建议点下方<b>「一键复制」</b>粘贴到微信「文件传输助手」或手机备忘录保存！'
          : '浏览器通常保存在手机<b>「文件管理 → Download / 下载」</b>文件夹。若找不到，也可直接点下方<b>「一键复制」</b>保存！'}
      </div>
    </div>
    <div class="btn-row">
      <button class="btn btn-primary sm" type="button" id="btn-copy-backup-json">📋 一键复制全部</button>
      ${canShare ? `<button class="btn btn-secondary sm" type="button" id="btn-share-backup-json">📤 系统分享</button>` : ''}
      <button class="btn btn-secondary sm" type="button" id="btn-dl-backup-json">⬇ 下载文件</button>
    </div>
    <div class="field">
      <label>备份预览（共 ${jsonStr.length} 字符，含 ${state.workouts.length} 条训练记录）</label>
      <textarea class="textarea tabular" id="export-json-textarea" rows="8" readonly style="font-size:11px">${esc(jsonStr)}</textarea>
    </div>
  `, (body) => {
    const ta = body.querySelector('#export-json-textarea');
    body.querySelector('#btn-copy-backup-json').addEventListener('click', async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(jsonStr);
        } else {
          ta.select();
          document.execCommand('copy');
        }
        showToast('已复制！快粘贴到微信文件传输助手或备忘录保存');
      } catch {
        ta.select();
        showToast('请长按上方文本框全选复制');
      }
    });
    body.querySelector('#btn-share-backup-json')?.addEventListener('click', async () => {
      try {
        await navigator.share({
          title: `APEX训练备份-${getTodayStr()}`,
          text: jsonStr
        });
      } catch {}
    });
    body.querySelector('#btn-dl-backup-json').addEventListener('click', () => {
      exportJSON(state);
      showToast(isNative ? '已尝试触发下载；如未找到请用上方「一键复制」' : '已下载到手机「Download / 下载」文件夹');
    });
  });
}

function openPasteImportModal() {
  openModal('粘贴 JSON 文本恢复', `
    <div class="dim">把你之前复制到微信或备忘录的完整 JSON 备份粘贴到下面即可恢复：</div>
    <div class="field">
      <textarea class="textarea tabular" id="paste-json-input" rows="8" placeholder='{"exportedAt": "...", "data": { ... }}'></textarea>
    </div>
    <button class="btn btn-primary full" type="button" id="btn-do-paste-import">立即恢复数据</button>
  `, (body) => {
    body.querySelector('#btn-do-paste-import').addEventListener('click', () => {
      const txt = body.querySelector('#paste-json-input').value.trim();
      if (!txt) {
        showToast('请先粘贴 JSON 内容');
        return;
      }
      try {
        importBackupText(txt);
      } catch (err) {
        console.error(err);
        showToast('恢复失败：JSON 格式不正确');
      }
    });
  });
}

// ==========================================
// 启动入口
// ==========================================
function init() {
  try {
    // 底部导航
    $$('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // 顶部栏
    applyTheme(state.profile.settings.theme);
    $('#btn-env-pill').addEventListener('click', toggleEnvMode);
    $('#btn-theme-toggle').addEventListener('click', toggleThemeQuick);
    $('#btn-open-settings').addEventListener('click', openSettingsModal);

    if (window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: light)');
      const onThemeChange = () => {
        if (state.profile.settings.theme === 'system') applyTheme('system');
      };
      if (mql.addEventListener) mql.addEventListener('change', onThemeChange);
      else if (mql.addListener) mql.addListener(onThemeChange);
    }

    // 弹窗关闭
    $('#modal-close').addEventListener('click', closeModal);
    $('#modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    // 悬浮倒计时器按钮
    $('#btn-timer-toggle').addEventListener('click', toggleTimerPause);
    $('#btn-timer-close').addEventListener('click', stopAndHideTimer);
    $$('[data-timer-adj]').forEach(btn => {
      btn.addEventListener('click', () => adjustTimer(Number(btn.dataset.timerAdj)));
    });

    // 启动时清理已被完成记录覆盖的陈旧草稿，避免再出现“昨天已完成却还冒出半成品”
    pruneCompletedStaleDrafts();

    // 若存在未完成的进行中/自定义训练草稿，启动时自动对齐其星期，防止被覆盖！
    if (state.activeDraft && hasDraftProgress(state.activeDraft)) {
      selectedDayOfWeek = state.activeDraft.dayOfWeek || selectedDayOfWeek;
    }

    // 多标签页 / Safari 与主屏 PWA 同步：其他页面写入时自动刷新内存状态，避免旧页覆盖新记录
    window.addEventListener('storage', (e) => {
      if (e.key === 'apex_athlete_state_v1') {
        state = loadState();
        pruneCompletedStaleDrafts();
        restoreTimerFromState();
        renderCurrentView();
      }
    });

    // 恢复熄屏/后台前正在进行的倒计时
    restoreTimerFromState();

    // 监听熄屏唤醒、切回前台、页面隐藏：立即校准绝对时间戳并落盘
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        syncTimerFromClock(true);
      } else {
        saveTimerState();
        persist();
      }
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', () => syncTimerFromClock(true));
    window.addEventListener('pageshow', () => syncTimerFromClock(true));
    window.addEventListener('pagehide', () => {
      saveTimerState();
      persist();
    });

    // 立即首屏渲染，绝不被 IndexedDB 阻塞在“加载中…”
    renderCurrentView();

    // 后台异步加载本地体态照与自定义提示音
    listPhotos()
      .then((items) => {
        photos = items;
        if (currentTab === 'body') renderBodyView();
      })
      .catch(() => {});

    getCustomSound()
      .then((rec) => {
        if (rec && rec.dataUrl) {
          customSoundDataUrl = rec.dataUrl;
          if (rec.name && !state.profile.settings.customSoundName) {
            state.profile.settings.customSoundName = rec.name;
          }
        }
      })
      .catch(() => {});

    // 注册 PWA Service Worker
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  } catch (err) {
    console.error('Init error:', err);
    const sub = $('#header-subtitle');
    if (sub) sub.textContent = '启动异常，请刷新重试';
    const todayEl = $('#view-today');
    if (todayEl) {
      todayEl.innerHTML = `<div class="card"><h3 class="card-title">页面启动出错</h3><p class="muted">${esc(err?.message || String(err))}</p><p class="dim">建议用系统自带 Safari / Chrome 浏览器打开，并清理缓存后重试。</p></div>`;
    }
  }
}

init();
