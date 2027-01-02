// 双层智能训练编排引擎：
// 1) 本地规则引擎（离线/零成本/毫秒级：周任务池 + 疲劳感知互换 + 时间压缩 + 降负荷）
// 2) DeepSeek AI 教练（可选接入：自然语言状态描述 + 结构化 JSON 课表 + 一键采纳）

import {
  WEEKLY_TEMPLATE,
  getPhaseForWeek,
  getSuggestedWeight,
  getWeekdayMon1,
  addDays
} from './data.js';

export const FATIGUE_OPTIONS = [
  { id: 'fresh', label: '状态满格', icon: '⚡' },
  { id: 'legs', label: '腿疲劳', icon: '🦵' },
  { id: 'upper_push', label: '胸肩疲劳', icon: '💪' },
  { id: 'back', label: '背/握力疲劳', icon: '🔙' },
  { id: 'overall', label: '整体疲惫', icon: '😴' }
];

export const TIME_OPTIONS = [
  { id: '30', label: '30分钟极简', minutes: 35 },
  { id: '60', label: '60分钟标准', minutes: 60 },
  { id: '90', label: '75–90分钟完整', minutes: 80 }
];

// 收集本周（周一~周日）已完成/未完成的任务池槽位
export function getWeekSlotStatus(state, todayStr) {
  const dow = getWeekdayMon1(todayStr);
  const weekStart = addDays(todayStr, -(dow - 1));
  const weekEnd = addDays(weekStart, 6);
  const doneCodes = new Set(
    state.workouts
      .filter(w => w.date >= weekStart && w.date <= weekEnd && w.code)
      .map(w => w.code)
  );
  const pending = WEEKLY_TEMPLATE.filter(d => d.type === 'strength' && !doneCodes.has(d.code));
  const pendingCardio = WEEKLY_TEMPLATE.filter(d => d.type === 'cardio' && !doneCodes.has(d.code));
  return { weekStart, weekEnd, doneCodes, pendingStrength: pending, pendingCardio };
}

// ==========================================
// 1. 本地规则智能调度引擎（离线可用）
// ==========================================
export function recommendTodayLocal({
  state,
  todayStr,
  weekNum,
  env,
  fatigue = ['fresh'],
  timeBudget = '60',
  hasSportToday = false
}) {
  const dow = getWeekdayMon1(todayStr);
  const todayTpl = WEEKLY_TEMPLATE.find(d => d.dayOfWeek === dow) || WEEKLY_TEMPLATE[0];
  const phase = getPhaseForWeek(weekNum);
  const slots = getWeekSlotStatus(state, todayStr);
  const fatSet = new Set(fatigue.filter(f => f !== 'fresh'));
  const yesterday = addDays(todayStr, -1);
  const hadHardSportRecently = state.extraSports.some(
    s => (s.date === todayStr || s.date === yesterday) && s.lowerImpact && s.minutes >= 45
  );
  const hadYesterdayWorkout = state.workouts.find(w => w.date === yesterday);
  const yesterdayMuscles = new Set();
  if (hadYesterdayWorkout) {
    const yt = WEEKLY_TEMPLATE.find(t => t.code === hadYesterdayWorkout.code);
    (yt?.muscleGroups || []).forEach(m => yesterdayMuscles.add(m));
  }

  // 若今天计划有球局，优先建议轻松恢复或极短核心/背部激活
  const reasons = [];
  let chosenTpl = todayTpl;
  let deloadFactor = 1.0;
  let rpeAdjust = 0;
  let swapped = false;

  if (hasSportToday) {
    reasons.push('今天已安排篮球/羽毛球等额外运动，避免叠加大负荷下肢。');
    const upperBack = slots.pendingStrength.find(t => t.muscleGroups.includes('back') && !t.muscleGroups.includes('legs'));
    if (upperBack && timeBudget !== '30') {
      chosenTpl = upperBack;
      swapped = chosenTpl.code !== todayTpl.code;
      deloadFactor = 0.7;
      rpeAdjust = -1;
      reasons.push(`若想顺带练力量，优先选「${upperBack.title}」并减量 30%（建议保留体力打球）。`);
    } else {
      chosenTpl = WEEKLY_TEMPLATE.find(d => d.code === 'REST-F') || todayTpl;
      swapped = chosenTpl.code !== todayTpl.code;
      reasons.push('建议今天直接把球局算作有氧/体能槽位，只做拉伸放松即可。');
    }
  } else {
    // 计算候选力量槽位的适配分数（避开疲劳肌群与昨日刚练肌群）
    const isFatiguedOverall = fatSet.has('overall');
    if (fatSet.has('legs') || hadHardSportRecently) {
      if (hadHardSportRecently) reasons.push('检测到今/昨日有高冲击球类/跑步记录，自动避开大负荷下肢。');
      else reasons.push('你标记了「腿疲劳」，已从本周任务池优先调换上肢/背部课。');
    }
    if (fatSet.has('upper_push')) reasons.push('你标记了「胸肩疲劳」，优先避开大重量水平推。');
    if (fatSet.has('back')) reasons.push('你标记了「背/握力疲劳」，优先避开高容量拉背。');

    const conflictWithToday = (tpl) => {
      const m = tpl.muscleGroups || [];
      if ((fatSet.has('legs') || hadHardSportRecently) && m.includes('legs')) return true;
      if (fatSet.has('upper_push') && m.includes('upper_push')) return true;
      if (fatSet.has('back') && m.includes('back')) return true;
      return false;
    };

    if (todayTpl.type === 'strength' && !conflictWithToday(todayTpl) && !slots.doneCodes.has(todayTpl.code)) {
      chosenTpl = todayTpl;
      reasons.push(`今日原定「${todayTpl.title}」与当前状态匹配，按周计划稳步推进。`);
    } else {
      // 从本周未完成的槽位里打分选最合适的一节
      const candidates = slots.pendingStrength.filter(t => !conflictWithToday(t));
      if (candidates.length) {
        candidates.sort((a, b) => {
          const score = (t) => {
            let s = 0;
            // 优先不与昨天重复肌群
            const overlap = (t.muscleGroups || []).filter(m => yesterdayMuscles.has(m)).length;
            s -= overlap * 10;
            // 背部弱项小加权
            if ((t.muscleGroups || []).includes('back')) s += 2;
            // 若原计划本来就是这个类型则加分
            if (t.code === todayTpl.code) s += 5;
            return s;
          };
          return score(b) - score(a);
        });
        chosenTpl = candidates[0];
        swapped = chosenTpl.code !== todayTpl.code;
        if (swapped) {
          reasons.push(`已为你将本周未完成的「${chosenTpl.title}」提前到今天，原「${todayTpl.title}」顺延至本周后续休息充足日，16周总刺激不变。`);
        }
      } else if (slots.pendingCardio.length && !hadHardSportRecently && !fatSet.has('legs')) {
        chosenTpl = slots.pendingCardio[0];
        swapped = chosenTpl.code !== todayTpl.code;
        reasons.push('相关力量肌群均在恢复中，改为先执行本周的「有氧心肺槽位」，保持减脂节奏。');
      } else {
        chosenTpl = WEEKLY_TEMPLATE.find(d => d.code === 'REST-F') || todayTpl;
        swapped = chosenTpl.code !== todayTpl.code;
        reasons.push('主要肌群都处于疲劳期或本周力量任务已接近完成，今天主动恢复收益更高！');
      }
    }

    if (isFatiguedOverall || hadHardSportRecently) {
      deloadFactor = Math.min(deloadFactor, 0.75);
      rpeAdjust = Math.min(rpeAdjust, -1);
      reasons.push('已自动开启轻量保护：组数减 1 组、目标 RPE 下调 1 档，避免过度疲劳。');
    }
  }

  // 构建可执行动作列表
  let exercises = chosenTpl.exercises.map(ex => {
    const spec = ex[env];
    let setCount = ex.sets;
    if (phase.volumeMultiplier < 0.8 && setCount >= 3) setCount -= 1;
    if (deloadFactor < 0.85 && setCount >= 2) setCount -= 1;
    const baseRpe = parseFloat(ex.rpe) || 8;
    const adjRpe = Math.max(5, Math.min(9.5, baseRpe + rpeAdjust));
    const weight = getSuggestedWeight(spec, state.profile, weekNum);
    const reps = env === 'home' && spec.homeReps ? spec.homeReps : ex.reps;
    return {
      id: ex.id,
      category: ex.category,
      name: spec.name,
      equip: spec.equip,
      cue: spec.cue,
      restSec: ex.restSec,
      fixedNote: spec.fixedNote || '',
      sets: setCount,
      reps,
      rpe: String(adjRpe),
      weight: weight ?? ''
    };
  });

  // 时间压缩（30分钟极简模式）
  if (timeBudget === '30' && exercises.length > 3) {
    const main = exercises.filter(e => e.category === 'main');
    const back = exercises.filter(e => e.category === 'back_priority');
    const powerOrCore = exercises.filter(e => e.category === 'power' || e.category === 'core' || e.category === 'accessory');
    const picked = [...main, ...back.slice(0, 1), ...powerOrCore.slice(0, 1)];
    const unique = [];
    const seen = new Set();
    for (const item of picked) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        unique.push({ ...item, sets: Math.min(item.sets, 3), restSec: Math.min(item.restSec || 60, 75) });
      }
    }
    exercises = unique.slice(0, 3);
    reasons.push('已压缩为「30分钟极简版」：仅保留最核心的 3 个动作，组休控在 75s 内。');
  } else if (timeBudget === '60' && exercises.length > 4 && chosenTpl.type === 'strength') {
    exercises = exercises.slice(0, 4);
    reasons.push('已精简为 4 个高收益动作，约 50–60 分钟完成。');
  }

  return {
    source: 'local',
    code: chosenTpl.code,
    dayOfWeek: chosenTpl.dayOfWeek,
    title: chosenTpl.title,
    subtitle: swapped ? `由智能调度从${chosenTpl.shortDay}调入今日` : chosenTpl.subtitle,
    swapped,
    estMinutes: timeBudget === '30' ? 35 : (timeBudget === '60' ? 55 : chosenTpl.estMinutes),
    coachReason: reasons.join(' '),
    exercises
  };
}

// ==========================================
// 2. DeepSeek AI 教练（可选接入）
// ==========================================
export async function requestDeepSeekPlan({
  apiKey,
  baseUrl = 'https://api.deepseek.com',
  model = 'deepseek-chat',
  state,
  todayStr,
  weekNum,
  env,
  fatigue = [],
  timeBudget = '60',
  hasSportToday = false,
  userNote = ''
}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('NO_API_KEY');
  }

  const phase = getPhaseForWeek(weekNum);
  const slots = getWeekSlotStatus(state, todayStr);
  const recentSports = state.extraSports.slice(-5).map(s => `${s.date} ${s.name}${s.minutes}分钟`);
  const recentWorkouts = state.workouts.slice(-5).map(w => `${w.date} ${w.title}(${w.env === 'home' ? '居家' : '健身房'})`);
  const fatLabels = fatigue.map(id => FATIGUE_OPTIONS.find(o => o.id === id)?.label || id).join('、') || '无特殊疲劳';

  const equipDesc = env === 'home'
    ? '寒假居家极简条件：仅有 10kg×2 可调节小哑铃 + 1 条弹力带 + 徒手/椅子/地面/户外。严禁安排杠铃、器械、龙门架、壶铃、单杠、健腹轮！背部动作请使用弹力带拉背/面拉/直臂下压、单臂哑铃慢离心划船、仰卧哑铃拉举、俯身反向飞鸟等。'
    : '学校商业健身房：杠铃、哑铃、龙门架、引体单杠、腿部器械、操场跑道齐全。';

  const systemPrompt = `你是顶级综合运动表现体能教练（融合 NSCA-CSCS 与国内一线运动表现体系如「大海运动表现」的核心编排理念）。你的任务是在不破坏用户16周周期化大计划的前提下，根据用户当天疲劳状态、可用时间和近期运动灵活编排「今天的训练课」。

【核心运动表现编排原则 — 务必体现在动作选择、顺序与要领中】
1. 质量与转化重于单纯堆重量：健身房力量必须能转化为跑、跳、急停、变向与对抗能力，强调动作节奏与发力速率（RFD，如“慢离心控稳 + 底部短暂停顿 + X爆发向心”）。
2. 严格的金字塔课内顺序：
   - 第1顺位：爆发力 / 速度 / 增强式 SSC 动作（如跳箱、纵跳、原地蹲跳爆发、短冲刺、拍手俯卧撑），**必须在神经完全新鲜、零疲劳时做**，组间休足、每组追求最高质量而非做喘。
   - 第2顺位：复合主项最大力量（多关节、全幅度、核心刚性），条件合适时可编排经典「复合对比训练（PAP 后激活增强）」（例如重负荷深蹲/硬拉后接轻负荷纵跳），并在 cue 中点明。
   - 第3顺位：薄弱项强化与单侧/多平面功能性辅助（保加利亚分腿蹲、单腿RDL、单臂划船、抗旋/抗屈伸核心、肩袖与膝踝稳定性 Prehab）。
   - 第4顺位：必要时放极短代谢收尾或拉伸放松，绝不让有氧疲劳毁掉神经爆发刺激。
3. 用户的薄弱项是背部力量（引体向上目前约${state.profile.benchmarks.pullupMax}次），推拉比须偏向拉动作（背部不疲劳时优先安排高质量拉背与肩胛控制）。
4. 严守场地器械限制，绝不编排场地没有的器械。
5. 必须严格返回合法 JSON 对象，不要包含任何多余说明或 Markdown 代码块以外的废话。
6. JSON 结构严格如下：
{
  "title": "今日训练标题（简短有力）",
  "subtitle": "一句亮点副标题（可点明使用的训练方法如 PAP 对比/增强式/慢离心爆发）",
  "code": "从 LOWER-A / UPPER-B / CARDIO-Z2 / LOWER-C / UPPER-D / SPORT-E / REST-F 中选最接近的槽位",
  "dayOfWeek": 1到7的整数（对应上面所选槽位）,
  "estMinutes": 预估分钟整数,
  "coachReason": "用2-3句清晰中文解释为什么今天这么排、如何体现运动表现转化、以及如何不破坏大周期",
  "exercises": [
    {
      "name": "动作名称",
      "equip": "器械",
      "category": "main | power | back_priority | accessory | core | cardio | mobility",
      "sets": 整数(1到5),
      "reps": "如 5 或 10-12/侧 或 30min",
      "restSec": 整数秒(0到180),
      "rpe": "如 7.5 或 8",
      "weight": "数字(kg，无负重则留空字符串)",
      "cue": "一句关键发力/节奏要领（可标注节奏如 3-1-X-0：下放3秒、停1秒、爆发向心）"
    }
  ]
}`;

  const userPrompt = `请为我编排今天的训练：
- 个人档案：男，${state.profile.age}岁，${state.profile.heightCm}cm，当前${state.profile.currentWeightKg}kg，目标${state.profile.targetWeightKg}kg（减脂+运动表现）
- 力量基准：深蹲5×5=${state.profile.benchmarks.squat5x5}kg，卧推5×5=${state.profile.benchmarks.bench5x5}kg，引体=${state.profile.benchmarks.pullupMax}次
- 当前周期：第${weekNum}/16周，阶段「${phase.name}」（强度提示：${phase.intensityHint}）
- 今日日期：${todayStr}
- 今日场地与器械限制：${equipDesc}
- 本周未完成力量槽位：${slots.pendingStrength.map(s => `${s.code}(${s.title})`).join('、') || '全部完成'}
- 最近训练记录：${recentWorkouts.join('；') || '暂无'}
- 最近球类/跑步记录：${recentSports.join('；') || '暂无'}
- 今日状态快检：疲劳部位=[${fatLabels}]，可用时间=${timeBudget}分钟，今日是否有球局=${hasSportToday ? '是' : '否'}
- 我的补充描述：${userNote || '无'}

请给出最科学、贴合我今天状态的 JSON 训练方案（动作数量 3–5 个，休息日可 1–2 个）。`;

  const endpoint = `${String(baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '')}/chat/completions`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${cleanKey}`
    },
    body: JSON.stringify({
      model: model || 'deepseek-chat',
      temperature: 0.4,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`API 请求失败 (${resp.status})${errText ? '：' + errText.slice(0, 120) : ''}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('API 返回内容为空');

  const jsonText = content.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const plan = JSON.parse(jsonText);
  if (!plan || !Array.isArray(plan.exercises) || !plan.exercises.length) {
    throw new Error('AI 返回的课表格式不完整，请重试');
  }

  return {
    source: 'deepseek',
    code: plan.code || 'UPPER-B',
    dayOfWeek: Math.max(1, Math.min(7, Number(plan.dayOfWeek) || getWeekdayMon1(todayStr))),
    title: String(plan.title || 'AI 定制今日训练'),
    subtitle: String(plan.subtitle || '由 DeepSeek AI 教练动态编排'),
    swapped: true,
    estMinutes: Number(plan.estMinutes) || Number(timeBudget) || 60,
    coachReason: String(plan.coachReason || '已结合你的疲劳与周期为你动态优化今日动作与容量。'),
    exercises: plan.exercises.map((ex, idx) => ({
      id: `ai_${Date.now()}_${idx}`,
      category: ex.category || 'accessory',
      name: String(ex.name || `动作 ${idx + 1}`),
      equip: String(ex.equip || (env === 'home' ? '居家器械' : '健身房')),
      cue: String(ex.cue || '注意动作控制与呼吸节奏'),
      restSec: Math.max(0, Math.min(240, Number(ex.restSec) || 90)),
      fixedNote: '',
      sets: Math.max(1, Math.min(6, Number(ex.sets) || 3)),
      reps: String(ex.reps || '10'),
      rpe: String(ex.rpe || '7.5'),
      weight: ex.weight === undefined || ex.weight === null ? '' : String(ex.weight)
    }))
  };
}

// ==========================================
// 3. DeepSeek AI 按用户自然语言实时增删改当前课表
// ==========================================
export async function requestDeepSeekModifyWorkout({
  apiKey,
  baseUrl = 'https://api.deepseek.com',
  model = 'deepseek-chat',
  currentWorkout,
  instruction,
  env,
  profile,
  weekNum
}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) throw new Error('NO_API_KEY');
  const cleanInst = String(instruction || '').trim();
  if (!cleanInst) throw new Error('请先输入你想怎么调整动作');

  const equipDesc = env === 'home'
    ? '寒假居家极简条件：仅有 10kg×2 可调节小哑铃 + 1 条弹力带 + 徒手/椅子/地面/户外。严禁安排杠铃、器械、龙门架、壶铃、单杠、健腹轮！'
    : '学校商业健身房：杠铃、哑铃、龙门架、引体单杠、腿部器械齐全。';

  // 把当前动作压缩为清晰 JSON，保留已完成组状态提示
  const compactExercises = (currentWorkout.exercises || []).map((ex, i) => ({
    index: i + 1,
    id: ex.id,
    name: ex.name,
    equip: ex.equip,
    category: ex.category || 'accessory',
    sets: Array.isArray(ex.sets) ? ex.sets.length : (Number(ex.sets) || 3),
    reps: Array.isArray(ex.sets) ? (ex.sets[0]?.reps || '10') : String(ex.reps || '10'),
    weight: Array.isArray(ex.sets) ? (ex.sets[0]?.weight ?? '') : (ex.weight ?? ''),
    rpe: Array.isArray(ex.sets) ? (ex.sets[0]?.rpe || '8') : String(ex.rpe || '8'),
    restSec: ex.restSec ?? 90,
    cue: ex.cue || '',
    completedSets: Array.isArray(ex.sets) ? ex.sets.filter(s => s.done).length : 0
  }));

  const systemPrompt = `你是专业运动表现体能教练（融合 CSCS 与「大海运动表现」等体系：爆发力优先、PAP 对比、发力速率 RFD、单侧功能性与背部推拉平衡）。用户正在查看或执行一份训练课表，请**严格根据用户的修改指令**增删改这份课表，没被要求改动且依然合理的动作请尽量原样保留（保留原 id 与已完成组数）。
要求：
1. 必须严格返回合法 JSON 对象，不要附加解释文字。
2. 严守当前场地器械限制：${equipDesc}
3. 若涉及新增或替换动作，优先选择能提升运动表现与动作质量的多关节/单侧/增强式变式，并在 cue 中注明关键节奏（如 3-1-X-0）。
4. JSON 格式：
{
  "title": "调整后的标题（没要求改可沿用原名）",
  "subtitle": "一句简短副标题",
  "estMinutes": 预估分钟整数,
  "changeSummary": "用1-2句中文简洁说明本次具体新增/替换/删除/调整了什么",
  "exercises": [
    {
      "id": "保留原id，如果是新增动作请填 new_1、new_2 等",
      "name": "动作名称",
      "equip": "器械",
      "category": "main | power | back_priority | accessory | core | cardio | mobility",
      "sets": 整数(1到6),
      "reps": "如 10-12 或 45s",
      "weight": "数字(kg，无负重则留空字符串)",
      "rpe": "如 8",
      "restSec": 整数秒(0到240),
      "cue": "一句动作要领"
    }
  ]
}`;

  const userPrompt = `当前周期：第${weekNum}/16周
用户力量基准：深蹲5×5=${profile.benchmarks.squat5x5}kg，卧推5×5=${profile.benchmarks.bench5x5}kg，引体=${profile.benchmarks.pullupMax}次
当前课表标题：${currentWorkout.title}
当前动作列表：
${JSON.stringify(compactExercises, null, 2)}

我的修改要求：${cleanInst}

请直接返回修改后的完整 JSON 课表。`;

  const endpoint = `${String(baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '')}/chat/completions`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${cleanKey}`
    },
    body: JSON.stringify({
      model: model || 'deepseek-chat',
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`API 请求失败 (${resp.status})${errText ? '：' + errText.slice(0, 120) : ''}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('API 返回内容为空');

  const jsonText = content.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(jsonText);
  if (!parsed || !Array.isArray(parsed.exercises) || !parsed.exercises.length) {
    throw new Error('AI 返回的动作列表无效，请重试');
  }

  return {
    title: String(parsed.title || currentWorkout.title || '定制训练课'),
    subtitle: String(parsed.subtitle || currentWorkout.subtitle || '已按你的要求微调'),
    estMinutes: Number(parsed.estMinutes) || Number(currentWorkout.estMinutes) || 60,
    changeSummary: String(parsed.changeSummary || '已按你的要求更新动作列表'),
    exercises: parsed.exercises.map((ex, idx) => ({
      id: ex.id && !String(ex.id).startsWith('new_') ? String(ex.id) : `mod_${Date.now()}_${idx}`,
      category: ex.category || 'accessory',
      name: String(ex.name || `动作 ${idx + 1}`),
      equip: String(ex.equip || (env === 'home' ? '居家器械' : '健身房')),
      cue: String(ex.cue || '控制节奏，注意呼吸'),
      restSec: Math.max(0, Math.min(240, Number(ex.restSec) || 90)),
      fixedNote: '',
      sets: Math.max(1, Math.min(6, Number(ex.sets) || 3)),
      reps: String(ex.reps || '10'),
      rpe: String(ex.rpe || '8'),
      weight: ex.weight === undefined || ex.weight === null ? '' : String(ex.weight)
    }))
  };
}

// ==========================================
// 4. DeepSeek AI 分析当天 / 某个周期训练情况
// ==========================================
export async function requestDeepSeekAnalyzeTraining({
  apiKey,
  baseUrl = 'https://api.deepseek.com',
  model = 'deepseek-chat',
  scopeLabel,
  scopeType, // 'day' | 'week' | 'phase' | 'single'
  profile,
  workouts = [],
  sports = [],
  metrics = [],
  extraContext = '',
  userQuestion = ''
}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) throw new Error('NO_API_KEY');

  const compactWorkouts = workouts.map(w => ({
    date: w.date,
    week: w.week,
    env: w.env === 'home' ? '居家' : '健身房',
    title: w.title,
    durationMin: w.durationMin,
    totalVolume: w.totalVolume,
    note: w.note || '',
    exercises: (w.exercises || []).map(e => ({
      name: e.name,
      category: e.category,
      doneSets: (e.sets || []).filter(s => s.done).length,
      totalSets: (e.sets || []).length,
      sampleSets: (e.sets || []).filter(s => s.done).slice(0, 5).map(s => `${s.weight || '自重'}×${s.reps}(RPE${s.rpe || '-'})`)
    }))
  }));

  const systemPrompt = `你是专业运动表现与力量训练数据分析教练。请基于用户的真实训练日志、额外运动和体重趋势，给出**客观、具体、不空泛**的训练情况复盘与下一步建议。
要求：
1. 必须严格返回合法 JSON 对象，不要包含额外文字。
2. 重点关注：训练完成度与容量质量、背部薄弱项刺激是否足够、疲劳与恢复风险（如球类+下肢叠加）、减脂与力量保持平衡。
3. JSON 格式严格如下：
{
  "headline": "一句核心结论（15-28字）",
  "score": 1到10的整数评分（数据极少时给中性客观分）,
  "highlights": ["亮点1", "亮点2"],
  "risks": ["需要关注的问题或风险1", "问题2"],
  "recommendations": ["具体可执行建议1", "具体建议2", "具体建议3"],
  "nextStep": "一句接下来最优先要做的小目标"
}`;

  const userPrompt = `分析范围：${scopeLabel}（类型：${scopeType}）
个人档案：男，${profile.age}岁，${profile.heightCm}cm，当前${profile.currentWeightKg}kg，目标${profile.targetWeightKg}kg（减脂+运动表现，薄弱项：背部力量/引体当前${profile.benchmarks.pullupMax}次）
基准成绩：深蹲5×5=${profile.benchmarks.squat5x5}kg，卧推5×5=${profile.benchmarks.bench5x5}kg
${extraContext ? `补充信息：${extraContext}\n` : ''}
训练记录（${compactWorkouts.length} 条）：
${compactWorkouts.length ? JSON.stringify(compactWorkouts, null, 2) : '该范围暂无已完成的训练记录'}

额外球类/有氧运动（${sports.length} 条）：
${sports.length ? sports.map(s => `${s.date} ${s.name} ${s.minutes}分钟(约${s.estKcal}kcal)`).join('；') : '无'}

身体指标记录（${metrics.length} 条）：
${metrics.length ? metrics.map(m => `${m.date} ${m.weightKg}kg${m.waistCm ? ` 腰围${m.waistCm}cm` : ''}${m.bodyFatPct ? ` 体脂${m.bodyFatPct}%` : ''}`).join('；') : '无'}

${userQuestion ? `用户重点想了解：${userQuestion}` : '请给出全面复盘与下阶段调整建议。'}`;

  const endpoint = `${String(baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '')}/chat/completions`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${cleanKey}`
    },
    body: JSON.stringify({
      model: model || 'deepseek-chat',
      temperature: 0.35,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`API 请求失败 (${resp.status})${errText ? '：' + errText.slice(0, 120) : ''}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('API 返回内容为空');

  const jsonText = content.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(jsonText);
  return {
    id: `rep_${Date.now()}`,
    scopeLabel,
    scopeType,
    createdAt: Date.now(),
    headline: String(parsed.headline || `${scopeLabel} 训练复盘完成`),
    score: Math.max(1, Math.min(10, Number(parsed.score) || 7)),
    highlights: Array.isArray(parsed.highlights) ? parsed.highlights.map(String) : [],
    risks: Array.isArray(parsed.risks) ? parsed.risks.map(String) : [],
    recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations.map(String) : [],
    nextStep: String(parsed.nextStep || '')
  };
}
