// 个人定制运动表现训练数据与 16 周周期化计划（2026-12-21 → 2027-04-11）
// 针对：男 / 21岁 / 169cm / 76kg(≈21%体脂) → 目标72kg | 深蹲5×5 110kg | 卧推5×5 75kg | 引体7-8次(背部强化)
// 寒假居家器械：10kg×2 可调节小哑铃 + 1 条弹力带 + 徒手/椅子/地面/户外（无单杠、无壶铃、无健腹轮）

export const DEFAULT_PROFILE = {
  name: 'APEX Athlete',
  sex: 'male',
  age: 21,
  heightCm: 169,
  startWeightKg: 76.0,
  currentWeightKg: 76.0,
  targetWeightKg: 72.0,
  estBodyFatPct: 21.0,
  benchmarks: {
    squat5x5: 110,      // kg
    bench5x5: 75,       // kg
    pullupMax: 8,       // 自重次数
    deadliftEst: 130,   // kg（估算，可修改）
    run5kMin: 26.5      // 估算5km分钟数（可修改）
  },
  planStartDate: '2026-12-21',
  winterBreakStart: '2027-01-10',
  winterBreakEnd: '2027-02-22',
  manualModeOverride: null, // null=按日程自动 | 'gym' | 'home'
  nutritionTargets: {
    calories: 2200,
    proteinG: 155,
    carbsG: 249,
    fatG: 65,
    waterL: 2.8
  },
  settings: {
    theme: 'dark',           // 'dark' | 'light' | 'system'
    soundEnabled: true,
    vibrateEnabled: true,
    soundVolume: 1.2,        // 0.5 ~ 2.0（默认超清增强）
    soundType: 'siren',      // 'siren' | 'bell' | 'whistle' | 'voice' | 'custom'
    voiceText: '时间到！别歇了，起来干下一组！',
    customSoundName: '',
    defaultRestSec: 90,
    autoStartTimer: true
  },
  // 非敏感的 AI 接口配置（API Key 单独存在 localStorage 的独立键中，绝不随导出泄漏）
  aiConfig: {
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat'
  }
};

export function estimate1RM(weightKg, reps) {
  const w = Number(weightKg) || 0;
  const r = Number(reps) || 0;
  if (w <= 0 || r <= 0) return 0;
  if (r === 1) return Math.round(w * 10) / 10;
  return Math.round((w * (1 + r / 30)) * 10) / 10;
}

export function calcMetabolism(profile) {
  const w = Number(profile.currentWeightKg) || 76;
  const h = Number(profile.heightCm) || 169;
  const a = Number(profile.age) || 21;
  const bmr = profile.sex === 'female'
    ? 10 * w + 6.25 * h - 5 * a - 161
    : 10 * w + 6.25 * h - 5 * a + 5;
  const tdee = Math.round(bmr * 1.55);
  const cutCalories = Math.round((tdee - 450) / 10) * 10;
  const proteinG = Math.round(w * 2.05);
  const fatG = Math.round(w * 0.85);
  const carbsG = Math.max(120, Math.round((cutCalories - proteinG * 4 - fatG * 9) / 4));
  return { bmr: Math.round(bmr), tdee, cutCalories, proteinG, fatG, carbsG };
}

export function round25(val) {
  return Math.round(val / 2.5) * 2.5;
}

// 16 周周期化大纲（结合 1/10 寒假居家与 2/22 开学返校）
export const PERIOD_PHASES = [
  {
    id: 'base',
    name: '积累期 · 力量与背部打底',
    shortName: '积累期',
    weeks: [1, 2, 3],
    color: '#00E59B',
    defaultEnv: 'gym',
    intensityHint: 'RPE 7–8 · 夯实动作模式与背部拉量',
    focus: '重启心肺 Zone 2 + 建立引体高频进步节奏 + 维持深蹲/卧推强度',
    volumeMultiplier: 1.0,
    intensityFactor: 1.0,
    repRangeNote: '主项按基准 92%–100% 稳步推进'
  },
  {
    id: 'deload1',
    name: '减载过渡周 · 寒假场地切换',
    shortName: '过渡减载',
    weeks: [4],
    color: '#38BDF8',
    defaultEnv: 'home',
    intensityHint: 'RPE 6–7 · 减量30%，适应10kg哑铃+弹力带节奏',
    focus: '放寒假切换至 10kg×2 哑铃 + 弹力带 + 单腿/慢离心技巧，让关节充分恢复',
    volumeMultiplier: 0.72,
    intensityFactor: 0.88,
    repRangeNote: '每项减少 1 组，保留 2–3 次余力'
  },
  {
    id: 'cut_density',
    name: '减脂强化期 · 代谢密度与背部',
    shortName: '减脂强化',
    weeks: [5, 6, 7, 8],
    color: '#FF6B35',
    defaultEnv: 'home',
    intensityHint: 'RPE 7.5–8.5 · 慢离心+停顿+缩短组休，拉高代谢消耗',
    focus: '用单腿蹲/弹力带叠阻/高密度拉背保住肌肉与力量，寒假高效减脂',
    volumeMultiplier: 1.05,
    intensityFactor: 1.02,
    repRangeNote: '居家强调3秒慢离心、底部停顿与高次数泵感'
  },
  {
    id: 'deload2',
    name: '减载恢复周 · 开学衔接',
    shortName: '恢复减载',
    weeks: [9],
    color: '#38BDF8',
    defaultEnv: 'home',
    intensityHint: 'RPE 6–7 · 消除累计疲劳，备战返校健身房',
    focus: '保持动作频率与神经激活，为返校大重量强化期蓄力',
    volumeMultiplier: 0.72,
    intensityFactor: 0.88,
    repRangeNote: '轻快控制，绝不力竭'
  },
  {
    id: 'strength_power',
    name: '力量与爆发强化期',
    shortName: '力量爆发',
    weeks: [10, 11, 12, 13],
    color: '#A78BFA',
    defaultEnv: 'gym',
    intensityHint: 'RPE 8–9 · 返校冲刺深蹲/卧推强度与负重引体',
    focus: '利用健身房杠铃恢复绝对力量峰值，引入负重引体与阈值间歇跑',
    volumeMultiplier: 1.0,
    intensityFactor: 1.06,
    repRangeNote: '主项逐步突破至 102%–108% 初始基准'
  },
  {
    id: 'peak',
    name: '峰值塑形与体能冲刺期',
    shortName: '峰值冲刺',
    weeks: [14, 15, 16],
    color: '#FACC15',
    defaultEnv: 'gym',
    intensityHint: 'RPE 8.5–9.5 · 冲刺 72kg + 结业体能测试',
    focus: '保持力量线条、收紧腰围，在第16周完成深蹲/卧推/引体/5km结业测评',
    volumeMultiplier: 0.9,
    intensityFactor: 1.1,
    repRangeNote: '第16周为测试周：检验16周综合蜕变成果'
  }
];

export function getPhaseForWeek(weekNum) {
  const clamped = Math.max(1, Math.min(16, Number(weekNum) || 1));
  return PERIOD_PHASES.find(p => p.weeks.includes(clamped)) || PERIOD_PHASES[0];
}

// 每日模板（1=周一 ... 7=周日）
// 居家版 home 严格限定为：10kg×2 小哑铃 + 1 条弹力带 + 徒手/椅子/地面/户外（无壶铃、无单杠、无健腹轮）
export const WEEKLY_TEMPLATE = [
  {
    dayOfWeek: 1,
    shortDay: '周一',
    code: 'LOWER-A',
    title: '下肢力量 + 爆发力 A',
    subtitle: '深蹲主项 · 纵跳爆发 · 后链护航',
    type: 'strength',
    muscleGroups: ['legs', 'core'],
    estMinutes: 75,
    tags: ['下肢力量', '爆发力', '核心'],
    warmup: ['开合跳/原地高抬腿 2分钟', '髋关节90/90灵活 两侧各10次', '徒手深蹲+停顿 2×8', '臀桥激活 2×12'],
    exercises: [
      {
        id: 'sq_main',
        category: 'main',
        sets: 5,
        reps: '5',
        restSec: 150,
        rpe: '8',
        gym: { name: '杠铃高杠深蹲', equip: '杠铃', cue: '核心绷紧，膝盖对齐脚尖，离心2秒，底部爆发蹬起', weightRule: 'squat5x5' },
        home: { name: '双哑铃底部停顿深蹲（10kg×2 + 3秒离心）', equip: '10kg×2哑铃', cue: '重量有限就靠质量取胜：下放3秒、底部停顿2秒不借力，再爆发站起；建议每组12–15次', fixedNote: '每组12-15次', homeReps: '12-15', homeWeight: 10 }
      },
      {
        id: 'jump_exp',
        category: 'power',
        sets: 4,
        reps: '5',
        restSec: 90,
        rpe: '7',
        gym: { name: '跳箱 / 原地高纵跳', equip: '跳箱/平地', cue: '追求每次最高跳跃速度，轻盈落地缓冲，不追求喘', fixedNote: '自重爆发' },
        home: { name: '原地纵跳 / 蹲跳爆发', equip: '徒手平地', cue: '摆臂充分伸髋跳至最高，落地静音屈膝缓冲，组间休足保持弹性', fixedNote: '自重爆发', homeReps: '6' }
      },
      {
        id: 'rdl_a',
        category: 'accessory',
        sets: 4,
        reps: '8',
        restSec: 90,
        rpe: '8',
        gym: { name: '杠铃罗马尼亚硬拉 (RDL)', equip: '杠铃', cue: '屈髋后推，杠铃贴腿下放至大腿后侧拉紧，臀部发力回正', weightRule: 'rdl' },
        home: { name: '哑铃单腿罗马尼亚硬拉（支撑版）', equip: '10kg×2哑铃', cue: '单腿承重把10kg×2效率翻倍！保持骨盆水平、背直，后链拉伸到极致再回正', fixedNote: '每侧10-12次', homeReps: '10-12/侧', homeWeight: 10 }
      },
      {
        id: 'pullup_grease_1',
        category: 'back_priority',
        sets: 3,
        reps: '5',
        restSec: 75,
        rpe: '7',
        gym: { name: '引体向上（背部高频技术组）', equip: '单杠', cue: '不力竭！专注沉肩启动、胸口向杠靠拢，为周五冲击高次做神经铺垫', fixedNote: '自重' },
        home: { name: '弹力带仰卧直臂下拉 / 站姿扩胸拉背', equip: '弹力带', cue: '无单杠居家保背高频组：双手拉紧弹力带置于面前，向两侧/向下强力收紧肩胛骨停顿2秒', fixedNote: '每组15-20次', homeReps: '15-20' }
      },
      {
        id: 'core_anti_ext',
        category: 'core',
        sets: 3,
        reps: '12',
        restSec: 60,
        rpe: '8',
        gym: { name: '健腹轮跪姿滚动 / 死虫式负重', equip: '健腹轮/垫', cue: '骨盆微后倾，绝不塌腰，感受腹直肌抗伸展', fixedNote: '自重' },
        home: { name: '哑铃负重死虫式 / RKC 强力平板支撑', equip: '地面+哑铃', cue: '双手举哑铃于胸前不动，下背死贴地面交替伸腿；极强核心抗伸展', fixedNote: '每侧10-12次', homeReps: '12/侧', homeWeight: 5 }
      }
    ]
  },
  {
    dayOfWeek: 2,
    shortDay: '周二',
    code: 'UPPER-B',
    title: '上肢力量 + 背部强化 B',
    subtitle: '卧推主项 · 背部拉量突破 · 肩袖稳定',
    type: 'strength',
    muscleGroups: ['upper_push', 'back'],
    estMinutes: 75,
    tags: ['上肢推拉', '背部强化', '核心'],
    warmup: ['弹力带肩部绕环 2×12', '弹力带面拉激活 2×15', '俯卧 Y-T-W 肩胛激活 2×8', '空杆/俯卧撑热身 2×10'],
    exercises: [
      {
        id: 'bp_main',
        category: 'main',
        sets: 5,
        reps: '5',
        restSec: 150,
        rpe: '8',
        gym: { name: '杠铃平板卧推', equip: '杠铃', cue: '沉肩收肩胛，脚蹬地传递力量，触胸微停后爆发推起', weightRule: 'bench5x5' },
        home: { name: '弹力带绕背负重俯卧撑（慢离心）', equip: '弹力带+徒手', cue: '弹力带绕过上背双手压紧，弥补10kg哑铃偏轻！下放3秒、底部停1秒爆发推起', fixedNote: '每组12-15次', homeReps: '12-15' }
      },
      {
        id: 'pu_main',
        category: 'back_priority',
        sets: 5,
        reps: '6-8',
        restSec: 120,
        rpe: '8.5',
        gym: { name: '正手宽距引体向上（主项突破）', equip: '单杠', cue: '背部力量强化核心！若后面力竭可补离心慢下3–4秒凑满总次数', fixedNote: '自重/后期负重' },
        home: { name: '双哑铃仰卧屈臂拉举（拉背+背阔拉伸）', equip: '10kg×2哑铃', cue: '无单杠核心练背替代：仰卧微屈肘向头后慢放至背阔强烈拉伸，用背部发力拉回胸上', fixedNote: '每组12-15次', homeReps: '12-15', homeWeight: 10 }
      },
      {
        id: 'row_heavy',
        category: 'back_priority',
        sets: 4,
        reps: '8-10',
        restSec: 90,
        rpe: '8',
        gym: { name: '杠铃俯身划船 / 胸托T杆划船', equip: '杠铃/器械', cue: '手肘贴近躯干向髋部拉，顶峰夹背停顿1秒', weightRule: 'row' },
        home: { name: '单臂哑铃支撑划船（顶部停顿2秒）', equip: '10kg哑铃', cue: '一手扶椅子稳定，另一手抓10kg拉至腰侧，顶峰死夹背停顿2秒、下放3秒压榨背阔', fixedNote: '每侧15-20次', homeReps: '15-20/侧', homeWeight: 10 }
      },
      {
        id: 'facepull',
        category: 'back_priority',
        sets: 3,
        reps: '15',
        restSec: 60,
        rpe: '7.5',
        gym: { name: '绳索面拉（肩后束+外旋）', equip: '龙门架', cue: '拉向额头两侧同时外旋大拇指指向后方，改善圆肩', fixedNote: '轻中重量' },
        home: { name: '弹力带面拉（脚踩或绕稳固椅背/柱子）', equip: '弹力带', cue: '拉向额头两侧并外旋双腕，大拇指朝后，顶峰停顿1秒', fixedNote: '每组15-20次', homeReps: '15-20' }
      },
      {
        id: 'carry_b',
        category: 'core',
        sets: 3,
        reps: '40m',
        restSec: 75,
        rpe: '8',
        gym: { name: '双哑铃/壶铃农夫行走', equip: '哑铃/壶铃', cue: '挺胸沉肩，核心锁死，强化握力与侧向稳定（直助引体！）', fixedNote: '双手大重量' },
        home: { name: '单侧哑铃侧平板 + 手提静态抗侧屈', equip: '10kg哑铃', cue: '单手持10kg哑铃直立原地高抬腿/小步行走45秒不歪斜，强化握力与核心抗侧屈', fixedNote: '每侧45秒', homeReps: '45s/侧', homeWeight: 10 }
      }
    ]
  },
  {
    dayOfWeek: 3,
    shortDay: '周三',
    code: 'CARDIO-Z2',
    title: '有氧心肺 / 灵活球类日',
    subtitle: 'Zone 2 慢跑 35分钟（或篮球/羽毛球抵扣）',
    type: 'cardio',
    muscleGroups: ['cardio'],
    estMinutes: 45,
    tags: ['心肺重建', '减脂', '可灵活替换'],
    warmup: ['快走 3分钟', '脚踝绕环与提踵 2×15', '动态弓步压腿 两侧各8次'],
    exercises: [
      {
        id: 'z2_run',
        category: 'cardio',
        sets: 1,
        reps: '35-45min',
        restSec: 0,
        rpe: '6',
        gym: { name: 'Zone 2 有氧慢跑（跑步机/操场）', equip: '操场/跑步机', cue: '心率控制在 135–152 bpm（能说完整句子），重建你的5km有氧引擎', fixedNote: '记录配速与时长' },
        home: { name: '户外 Zone 2 慢跑 / 室内原地低冲击燃脂操', equip: '户外/地面', cue: '心率135–152 bpm慢跑35–45分钟；若下雨改用开合跳+高抬腿+阴影拳击间歇30分钟', fixedNote: '记录时长' }
      },
      {
        id: 'mobility_c',
        category: 'mobility',
        sets: 2,
        reps: '60s',
        restSec: 30,
        rpe: '5',
        gym: { name: '胸椎旋转 + 髋屈肌拉伸', equip: '瑜伽垫', cue: '放松昨天上肢与周一深蹲后的紧绷区域', fixedNote: '拉伸放松' },
        home: { name: '全身流动拉伸（重点胸背与髋屈肌）', equip: '地面', cue: '重点拉伸背阔肌、胸肌、髋屈肌与小腿', fixedNote: '拉伸放松' }
      }
    ]
  },
  {
    dayOfWeek: 4,
    shortDay: '周四',
    code: 'LOWER-C',
    title: '下肢后链 + 敏捷爆发 C',
    subtitle: '硬拉/臀推 · 单腿力量 · 核心',
    type: 'strength',
    muscleGroups: ['legs', 'core'],
    estMinutes: 75,
    tags: ['后链力量', '单腿稳定', '敏捷冲刺'],
    warmup: ['慢跑或高抬腿 2分钟', '单腿臀桥 两侧各10次', '侧向滑步 2×10m', '徒手髋铰链热身 2×10'],
    exercises: [
      {
        id: 'dl_main',
        category: 'main',
        sets: 4,
        reps: '5',
        restSec: 150,
        rpe: '8',
        gym: { name: '传统硬拉 / 六角杠硬拉', equip: '杠铃', cue: '拉直手臂、憋气锁住背阔肌（同时练背！），用腿蹬地启动', weightRule: 'deadlift' },
        home: { name: '弹力带 + 双哑铃宽距臀桥/铰链爆发', equip: '10kg×2哑铃+弹力带', cue: '弹力带踩脚下绕颈后（或双哑铃贴髋）做快速伸髋臀桥/硬拉，每组15次爆发发力', fixedNote: '每组15次', homeReps: '15', homeWeight: 10 }
      },
      {
        id: 'bss_c',
        category: 'accessory',
        sets: 3,
        reps: '10/侧',
        restSec: 90,
        rpe: '8',
        gym: { name: '保加利亚分腿蹲', equip: '哑铃/凳', cue: '前倾微加大臀部参与，打磨篮球/羽毛球急停所需的单腿力量', fixedNote: '双手持哑铃' },
        home: { name: '保加利亚分腿蹲（后脚搭椅子/沙发）', equip: '10kg×2哑铃+椅子', cue: '10kg×2单腿练效果堪比大重量！下放3秒、最低点停1秒再蹬起', fixedNote: '每侧10-12次', homeReps: '10-12/侧', homeWeight: 10 }
      },
      {
        id: 'ham_c',
        category: 'accessory',
        sets: 3,
        reps: '10-12',
        restSec: 75,
        rpe: '8',
        gym: { name: '俯卧/坐姿腿弯举', equip: '器械', cue: '充分屈膝收紧腘绳肌，预防冲刺与打球拉伤', fixedNote: '中等重量' },
        home: { name: '单腿抬高臀桥 / 毛巾地面滑行腿弯举', equip: '徒手/毛巾地面', cue: '仰卧双脚踩毛巾在地板上把脚跟匀速拉向臀部再慢放，腘绳肌燃感极强', fixedNote: '每组12-15次', homeReps: '12-15' }
      },
      {
        id: 'sprint_c',
        category: 'power',
        sets: 5,
        reps: '40m',
        restSec: 90,
        rpe: '8',
        gym: { name: '操场加速冲刺 / 战绳冲刺 15s', equip: '操场/战绳', cue: '85%–90% 最大速度（保护脚踝不强行极限），体会运动员弹性', fixedNote: '高爆发' },
        home: { name: '户外加速跑 / 波比跳高抬腿冲刺 20s', equip: '户外/徒手', cue: '85%强度冲刺后走回/休息恢复呼吸再做下一组', fixedNote: '高爆发', homeReps: '20s' }
      },
      {
        id: 'hkr_c',
        category: 'core',
        sets: 3,
        reps: '10-12',
        restSec: 60,
        rpe: '8',
        gym: { name: '悬垂举腿（骨盆卷起）', equip: '单杠', cue: '别只抬腿！把尾骨卷向肚脐，同时增强抓握与核心', fixedNote: '自重' },
        home: { name: '仰卧反向卷腹（抬臀卷骨盆）', equip: '地面', cue: '无单杠核心替代：手抓身后稳固家具或压地，将骨盆卷离地面慢放控制', fixedNote: '每组15次', homeReps: '15' }
      }
    ]
  },
  {
    dayOfWeek: 5,
    shortDay: '周五',
    code: 'UPPER-D',
    title: '上肢综合 + 背部容量 D',
    subtitle: '垂直推 · 背部容量超级组 · 心肺收尾',
    type: 'strength',
    muscleGroups: ['upper_push', 'back'],
    estMinutes: 70,
    tags: ['肩膀推举', '背部容量', '代谢体能'],
    warmup: ['弹力带扩胸与肩外旋 2×15', '猫牛式胸椎活动 10次', '轻哑铃推举热身 2×10'],
    exercises: [
      {
        id: 'ohp_d',
        category: 'main',
        sets: 4,
        reps: '6-8',
        restSec: 120,
        rpe: '8',
        gym: { name: '站姿杠铃推举 / 哑铃肩推', equip: '杠铃/哑铃', cue: '臀腹收紧不反弓腰椎，推至耳旁锁死肩胛上回旋', weightRule: 'ohp' },
        home: { name: '站姿单臂/双臂哑铃实力推（10kg）', equip: '10kg×2哑铃', cue: '单臂推举可同时榨干核心抗侧屈稳定性，控制慢下2秒', fixedNote: '每组10-12次', homeReps: '10-12', homeWeight: 10 }
      },
      {
        id: 'lat_d',
        category: 'back_priority',
        sets: 4,
        reps: '10-12',
        restSec: 75,
        rpe: '8.5',
        gym: { name: '反手窄距高位下拉 / 辅助引体', equip: '龙门架/单杠', cue: '彻底挤压背阔肌下沿，顶峰停顿1秒，补足背部总容量', fixedNote: '控制离心' },
        home: { name: '脚踩弹力带俯身划船（叠阻拉背）', equip: '弹力带', cue: '双脚踩宽调整阻力！手肘贴肋拉向髋部，顶峰挤压背阔停顿2秒，做满容量', fixedNote: '每组15-20次', homeReps: '15-20' }
      },
      {
        id: 'inc_push',
        category: 'accessory',
        sets: 3,
        reps: '10',
        restSec: 75,
        rpe: '8',
        gym: { name: '上斜哑铃卧推', equip: '哑铃/上斜凳', cue: '30度角度雕塑上胸与前束衔接，打造立体运动员胸肩线条', fixedNote: '中等重量' },
        home: { name: '垫高脚上斜俯卧撑 / 爆发推起俯卧撑', equip: '椅子+徒手', cue: '脚垫椅子上专门雕塑上胸与前束，或平地爆发推起离地', fixedNote: '每组12-15次', homeReps: '12-15' }
      },
      {
        id: 'rear_d',
        category: 'back_priority',
        sets: 4,
        reps: '15',
        restSec: 60,
        rpe: '8',
        gym: { name: '坐姿绳索划船（宽握拉向胸口）', equip: '龙门架', cue: '专门攻击斜方肌中下部与菱形肌，让背部立体感暴涨', fixedNote: '轻中重量' },
        home: { name: '俯身哑铃反向飞鸟 + 弹力带扩胸', equip: '哑铃/弹力带', cue: '轻重量高控制！肩胛主动向脊柱夹紧，不要耸肩代偿，打造立体上背', fixedNote: '每组15-20次', homeReps: '15-20', homeWeight: 5 }
      },
      {
        id: 'finisher_d',
        category: 'cardio',
        sets: 4,
        reps: '40s动/20s休',
        restSec: 20,
        rpe: '8.5',
        gym: { name: 'EMOM/Tabata 体能收尾（壶铃摆荡/划船机）', equip: '壶铃/划船机', cue: '4轮高强度收尾拉升燃脂后燃效应，总计仅4分钟', fixedNote: '高燃脂' },
        home: { name: '4轮燃脂收尾（登山跑 + 哑铃火箭推）', equip: '10kg哑铃+地面', cue: '前20秒快速登山跑 + 后20秒轻快哑铃深蹲推举，休20秒循环4轮', fixedNote: '高燃脂', homeReps: '40s/20s' }
      }
    ]
  },
  {
    dayOfWeek: 6,
    shortDay: '周六',
    code: 'SPORT-E',
    title: '弹性运动 / 专项体能 E',
    subtitle: '打篮球 / 羽毛球 / 间歇跑（随心切换）',
    type: 'cardio',
    muscleGroups: ['cardio'],
    estMinutes: 60,
    tags: ['球类友好', '间歇跑', '减脂'],
    warmup: ['关节活动 5分钟', '动态拉伸与轻跳 3分钟'],
    exercises: [
      {
        id: 'sport_flex',
        category: 'cardio',
        sets: 1,
        reps: '45-60min',
        restSec: 0,
        rpe: '7',
        gym: { name: '球类运动 OR 400m×6 间歇跑', equip: '球场/操场', cue: '有球局就痛快去打球并在首页“记录额外运动”；无球局做间歇跑冲刺心肺上限', fixedNote: '灵活二选一' },
        home: { name: '球类运动 OR 户外法特莱克变速跑', equip: '户外/球场', cue: '慢跑2分钟+快跑1分钟交替 8 轮，轻松燃脂400+ kcal', fixedNote: '灵活二选一' }
      }
    ]
  },
  {
    dayOfWeek: 7,
    shortDay: '周日',
    code: 'REST-F',
    title: '完全休息 & 周复盘',
    subtitle: '测体重腰围 · 拍体态对比照 · 规划下周',
    type: 'rest',
    muscleGroups: [],
    estMinutes: 15,
    tags: ['恢复', '体态拍照', '数据复盘'],
    warmup: [],
    exercises: [
      {
        id: 'weekly_review',
        category: 'mobility',
        sets: 1,
        reps: '15min',
        restSec: 0,
        rpe: '3',
        gym: { name: '主动散步 30分钟 + 泡沫轴全身放松', equip: '户外/泡沫轴', cue: '空腹记录晨起体重、腰围，去“体态”页上传本周对比照', fixedNote: '恢复日' },
        home: { name: '主动散步 30分钟 + 地面全身拉伸', equip: '户外/地面', cue: '空腹记录晨起体重、腰围，去“体态”页上传本周对比照', fixedNote: '恢复日' }
      }
    ]
  }
];

export function getSuggestedWeight(exObj, profile, weekNum) {
  if (!exObj) return null;
  if (exObj.homeWeight !== undefined) return exObj.homeWeight;
  if (!exObj.weightRule) return null;
  const phase = getPhaseForWeek(weekNum);
  const b = profile.benchmarks || DEFAULT_PROFILE.benchmarks;
  const f = phase.intensityFactor || 1.0;

  let base = 0;
  switch (exObj.weightRule) {
    case 'squat5x5':
      base = (b.squat5x5 || 110) * (weekNum === 1 ? 0.92 : weekNum === 2 ? 0.96 : weekNum === 3 ? 1.0 : f);
      break;
    case 'bench5x5':
      base = (b.bench5x5 || 75) * (weekNum === 1 ? 0.92 : weekNum === 2 ? 0.96 : weekNum === 3 ? 1.0 : f);
      break;
    case 'rdl':
      base = (b.squat5x5 || 110) * 0.65 * f;
      break;
    case 'deadlift':
      base = (b.deadliftEst || 130) * 0.80 * f;
      break;
    case 'row':
      base = (b.bench5x5 || 75) * 0.78 * f;
      break;
    case 'ohp':
      base = (b.bench5x5 || 75) * 0.56 * f;
      break;
    default:
      return null;
  }
  return round25(Math.max(20, base));
}

// 为任意周期周次生成预览课表（不修改 state）
export function buildWeekSchedulePreview(weekNum, env, profile) {
  const phase = getPhaseForWeek(weekNum);
  const targetEnv = env || phase.defaultEnv;
  const wkStart = addDays(profile.planStartDate, (weekNum - 1) * 7);
  const days = WEEKLY_TEMPLATE.map(tpl => {
    const exercises = tpl.exercises.map(ex => {
      const spec = ex[targetEnv];
      let sets = ex.sets;
      if (phase.volumeMultiplier < 0.8 && sets >= 3) sets -= 1;
      const weight = getSuggestedWeight(spec, profile, weekNum);
      const reps = targetEnv === 'home' && spec.homeReps ? spec.homeReps : ex.reps;
      return {
        id: ex.id,
        category: ex.category,
        name: spec.name,
        equip: spec.equip,
        sets,
        reps,
        weight,
        rpe: ex.rpe,
        cue: spec.cue
      };
    });
    return {
      dayOfWeek: tpl.dayOfWeek,
      shortDay: tpl.shortDay,
      date: addDays(wkStart, tpl.dayOfWeek - 1),
      code: tpl.code,
      title: tpl.title,
      type: tpl.type,
      estMinutes: tpl.estMinutes,
      exercises
    };
  });
  return { weekNum, phase, env: targetEnv, wkStart, wkEnd: addDays(wkStart, 6), days };
}

export const EXTRA_SPORT_PRESETS = [
  { id: 'basketball', name: '篮球', icon: '🏀', kcalPerHour: 520, lowerImpact: true, tip: '急停跳投对下肢神经消耗较大，若超过60分钟，建议将明日高强度深蹲/硬拉减量1组或调至RPE 7。' },
  { id: 'badminton', name: '羽毛球', icon: '🏸', kcalPerHour: 450, lowerImpact: true, tip: '步伐与挥拍兼顾心肺和肩袖，可完全抵扣本周一次 Zone 2 有氧。' },
  { id: 'run5k', name: '跑步 (5km+)', icon: '🏃', kcalPerHour: 580, lowerImpact: true, tip: '已有效覆盖有氧刺激，注意补充水分、电解质和碳水。' },
  { id: 'swim', name: '游泳', icon: '🏊', kcalPerHour: 500, lowerImpact: false, tip: '低冲击全身心肺训练，对下肢关节极度友好！' },
  { id: 'walk', name: '快走/骑行恢复', icon: '🚶', kcalPerHour: 260, lowerImpact: false, tip: '完美的主动恢复方式，有助于增加非运动消耗（NEAT）。' }
];

export const QUICK_FOOD_LIBRARY = [
  { id: 'canteen_1', name: '食堂两荤一素 + 1碗米饭', meal: 'lunch', kcal: 680, p: 36, c: 78, f: 22 },
  { id: 'canteen_2', name: '食堂一荤两素 + 半碗米饭', meal: 'dinner', kcal: 480, p: 26, c: 48, f: 18 },
  { id: 'chicken_rice', name: '黄焖鸡/鸡腿饭（去皮少汁）', meal: 'lunch', kcal: 620, p: 42, c: 68, f: 18 },
  { id: 'beef_noodle', name: '牛肉面 + 卤蛋 + 瘦牛肉加量', meal: 'lunch', kcal: 590, p: 38, c: 72, f: 14 },
  { id: 'poke_salad', name: '轻食鸡胸肉沙拉/波奇饭', meal: 'dinner', kcal: 460, p: 38, c: 42, f: 14 },
  { id: 'eggs_2', name: '水煮蛋/茶叶蛋 ×2', meal: 'breakfast', kcal: 150, p: 13, c: 2, f: 10 },
  { id: 'soy_milk', name: '无糖豆浆 / 脱脂牛奶 300ml', meal: 'breakfast', kcal: 110, p: 10, c: 12, f: 3 },
  { id: 'whey', name: '乳清蛋白粉 1勺', meal: 'snack', kcal: 120, p: 24, c: 3, f: 1 },
  { id: 'oats_egg', name: '食堂包子2个 + 蛋 + 豆浆', meal: 'breakfast', kcal: 480, p: 22, c: 62, f: 15 },
  { id: 'banana', name: '香蕉 1根（练前/练后补糖）', meal: 'snack', kcal: 105, p: 1, c: 27, f: 0 },
  { id: 'chicken_breast', name: '即食鸡胸肉 1袋 (100g)', meal: 'snack', kcal: 130, p: 26, c: 2, f: 2 },
  { id: 'corn', name: '玉米 1根 / 红薯 1个', meal: 'snack', kcal: 160, p: 4, c: 35, f: 1 }
];

export function resolveEnvForDate(dateStr, profile) {
  if (profile.manualModeOverride === 'gym' || profile.manualModeOverride === 'home') {
    return { env: profile.manualModeOverride, isOverride: true, reason: '手动切换' };
  }
  const d = dateStr || getTodayStr();
  if (d >= profile.winterBreakStart && d < profile.winterBreakEnd) {
    return { env: 'home', isOverride: false, reason: '寒假居家日程' };
  }
  return { env: 'gym', isOverride: false, reason: '学校健身房日程' };
}

export function getCycleWeekForDate(dateStr, profile) {
  const start = new Date(profile.planStartDate + 'T00:00:00');
  const target = new Date((dateStr || getTodayStr()) + 'T00:00:00');
  const diffDays = Math.floor((target - start) / 86400000);
  if (diffDays < 0) return { week: 1, isPrep: true, daysUntilStart: Math.abs(diffDays) };
  const week = Math.floor(diffDays / 7) + 1;
  return { week: Math.min(16, week), rawWeek: week, isPrep: false, daysUntilStart: 0 };
}

export function getTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function getWeekdayMon1(dateStr) {
  const d = new Date((dateStr || getTodayStr()) + 'T00:00:00');
  const day = d.getDay();
  return day === 0 ? 7 : day;
}

export function formatShortDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}
