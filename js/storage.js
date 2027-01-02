// 本地离线存储引擎：localStorage (结构化训练/饮食/体重) + IndexedDB (体态对比照片)
import { DEFAULT_PROFILE, getTodayStr } from './data.js';

const STORAGE_KEY = 'apex_athlete_state_v1';
const AI_KEY_STORAGE = 'apex_athlete_ai_key_v1';
const PHOTO_DB_NAME = 'apex_athlete_photos_v1';
const PHOTO_STORE = 'photos';
const SOUND_DB_NAME = 'apex_athlete_sounds_v1';
const SOUND_STORE = 'sounds';

function openSoundDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SOUND_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SOUND_STORE)) {
        db.createObjectStore(SOUND_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCustomSound({ name, dataUrl }) {
  const db = await openSoundDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SOUND_STORE, 'readwrite');
    tx.objectStore(SOUND_STORE).put({ id: 'rest_complete', name, dataUrl, updatedAt: Date.now() });
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCustomSound() {
  try {
    const db = await openSoundDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SOUND_STORE, 'readonly');
      const req = tx.objectStore(SOUND_STORE).get('rest_complete');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteCustomSound() {
  try {
    const db = await openSoundDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SOUND_STORE, 'readwrite');
      tx.objectStore(SOUND_STORE).delete('rest_complete');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    return false;
  }
}

// API Key 单独保存在手机本地，绝不随 JSON 导出备份泄露
export function getSavedApiKey() {
  try {
    return (localStorage.getItem(AI_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function setSavedApiKey(key) {
  try {
    const clean = String(key || '').trim();
    if (!clean) localStorage.removeItem(AI_KEY_STORAGE);
    else localStorage.setItem(AI_KEY_STORAGE, clean);
    return true;
  } catch {
    return false;
  }
}

export function createInitialState() {
  const today = getTodayStr();
  return {
    version: 1,
    profile: JSON.parse(JSON.stringify(DEFAULT_PROFILE)),
    // 训练记录：数组，每次完成或暂存的训练课
    // { id, date, week, phaseId, env, code, title, durationMin, note, exercises: [{ id, name, sets: [{ weight, reps, rpe, done }] }], totalVolume, completedAt }
    workouts: [],
    // 额外球类/有氧运动：{ id, date, typeId, name, icon, minutes, intensity, estKcal, note }
    extraSports: [],
    // 饮食记录：{ [dateStr]: { waterL: 0, items: [{ id, name, meal, kcal, p, c, f, ts }] } }
    nutritionLogs: {},
    // 身体指标记录：{ id, date, weightKg, waistCm, bodyFatPct, note }
    bodyMetrics: [
      {
        id: 'seed_metric_0',
        date: today,
        weightKg: DEFAULT_PROFILE.startWeightKg,
        waistCm: null,
        bodyFatPct: DEFAULT_PROFILE.estBodyFatPct,
        note: '初始基准记录'
      }
    ],
    // 当天正在进行中的训练草稿（防手机切后台/熄屏丢失）
    activeDraft: null,
    // 按「场地+星期」持久化的编辑草稿池，避免切换日期/刷新覆盖已改动作或进度
    draftsByKey: {},
    // 悬浮倒计时持久化（基于绝对时间戳 endTime，熄屏/切后台/重开仍精准倒计时）
    activeTimer: null,
    // 保存的 AI 训练分析复盘报告（支持当天与各周期周/阶段）
    aiReports: []
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    const base = createInitialState();
    return {
      ...base,
      ...parsed,
      profile: {
        ...base.profile,
        ...(parsed.profile || {}),
        benchmarks: {
          ...base.profile.benchmarks,
          ...(parsed.profile?.benchmarks || {})
        },
        nutritionTargets: {
          ...base.profile.nutritionTargets,
          ...(parsed.profile?.nutritionTargets || {})
        },
        settings: {
          ...base.profile.settings,
          ...(parsed.profile?.settings || {})
        },
        aiConfig: {
          ...base.profile.aiConfig,
          ...(parsed.profile?.aiConfig || {})
        }
      },
      workouts: Array.isArray(parsed.workouts) ? parsed.workouts : [],
      extraSports: Array.isArray(parsed.extraSports) ? parsed.extraSports : [],
      nutritionLogs: parsed.nutritionLogs && typeof parsed.nutritionLogs === 'object' ? parsed.nutritionLogs : {},
      bodyMetrics: Array.isArray(parsed.bodyMetrics) && parsed.bodyMetrics.length ? parsed.bodyMetrics : base.bodyMetrics,
      draftsByKey: parsed.draftsByKey && typeof parsed.draftsByKey === 'object' ? parsed.draftsByKey : {},
      activeTimer: parsed.activeTimer && typeof parsed.activeTimer === 'object' ? parsed.activeTimer : null,
      aiReports: Array.isArray(parsed.aiReports) ? parsed.aiReports : []
    };
  } catch (e) {
    console.warn('loadState failed, using default', e);
    return createInitialState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    console.error('saveState failed', e);
    return false;
  }
}

// IndexedDB for compressed progress photos
function openPhotoDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PHOTO_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE)) {
        const store = db.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listPhotos() {
  try {
    const db = await openPhotoDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readonly');
      const store = tx.objectStore(PHOTO_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = req.result || [];
        items.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.warn('IndexedDB unavailable', e);
    return [];
  }
}

export async function addPhoto(photoObj) {
  const db = await openPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).put(photoObj);
    tx.oncomplete = () => resolve(photoObj);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePhoto(id) {
  const db = await openPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

// 压缩上传图片至合适大小（最长边 1080px，JPEG 0.8），省空间又清晰
export function compressImageFile(file, maxDim = 1080, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (Math.max(w, h) > maxDim) {
          const ratio = maxDim / Math.max(w, h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// 生成完整 JSON 备份字符串（方便复制/分享/下载）
export function buildBackupJSONString(state) {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'APEX Athlete PWA',
    data: state
  };
  return JSON.stringify(payload, null, 2);
}

// 智能导出文件：
// - 安卓原生 APK：通过 Capacitor Filesystem 写入手机 Documents 文件夹，并拉起原生 Share 面板分享/另存为真实文件
// - 手机/电脑浏览器：触发标准浏览器下载到 Download / 下载 文件夹
async function exportFileSmart({ content, filename, mime, title }) {
  try {
    const cap = window.Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      const Filesystem = cap.Plugins?.Filesystem;
      const Share = cap.Plugins?.Share;
      if (Filesystem && typeof Filesystem.writeFile === 'function') {
        const res = await Filesystem.writeFile({
          path: filename,
          data: content,
          directory: 'DOCUMENTS',
          encoding: 'utf8',
          recursive: true
        });
        if (Share && typeof Share.share === 'function' && res?.uri) {
          try {
            await Share.share({
              title: title || filename,
              url: res.uri,
              dialogTitle: '保存或分享导出文件'
            });
          } catch {}
        }
        return { ok: true, mode: 'native', location: `Documents/${filename}` };
      }
    }
  } catch (e) {
    console.warn('Native export failed, falling back to browser download:', e);
  }
  downloadText(content, filename, mime);
  return { ok: true, mode: 'browser', location: `Download/${filename}` };
}

// 导出完整 JSON 备份
export async function exportJSON(state) {
  const filename = `apex-athlete-backup-${getTodayStr()}.json`;
  return exportFileSmart({
    content: buildBackupJSONString(state),
    filename,
    mime: 'application/json;charset=utf-8',
    title: filename
  });
}

// 生成 CSV 训练明细字符串（含 BOM 以便 Excel/WPS 直接打开中文不乱码）
export function buildWorkoutsCSVString(state) {
  const header = ['日期', '周期周数', '场地模式', '训练课', '动作名称', '组号', '重量(kg)', '次数/时长', 'RPE', '是否完成'];
  const rows = [header.join(',')];
  for (const w of state.workouts) {
    for (const ex of (w.exercises || [])) {
      (ex.sets || []).forEach((s, idx) => {
        rows.push([
          w.date,
          w.week,
          w.env === 'home' ? '居家' : '健身房',
          csvCell(w.title),
          csvCell(ex.name),
          idx + 1,
          s.weight ?? '',
          csvCell(s.reps ?? ''),
          s.rpe ?? '',
          s.done ? '是' : '否'
        ].join(','));
      });
    }
  }
  return '\uFEFF' + rows.join('\n');
}

// 导出 CSV 训练明细表
export async function exportWorkoutsCSV(state) {
  const filename = `apex-workouts-${getTodayStr()}.csv`;
  return exportFileSmart({
    content: buildWorkoutsCSVString(state),
    filename,
    mime: 'text/csv;charset=utf-8',
    title: filename
  });
}

function csvCell(v) {
  const s = String(v ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadText(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 150);
}
