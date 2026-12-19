// 个人定制运动表现训练数据与 16 周周期化计划（2026-12-21 → 2027-04-11）
// 针对：男 / 21岁 / 169cm / 76kg(≈21%体脂) → 目标72kg | 深蹲5×5 110kg | 卧推5×5 75kg | 引体7-8次(背部强化)

export const DEFAULT_PROFILE = {
  name: 'APEX Athlete',
  sex: 'male',
  age: 21,
  heightCm: 169,
  startWeightKg: 76.0,
  currentWeightKg: 76.0,
  targetWeightKg: 72.0,
  estBodyFatPct: 21.0,
  // 基准成绩（用于自动估算起始重量与进步曲线）
  benchmarks: {
    squat5x5: 110,      // kg
    bench5x5: 75,       // kg
    pullupMax: 8,       // 自重次数
    deadliftEst: 130,   // kg（估算，可修改）
    run5kMin: 26.5      // 估算5km分钟数（可修改）
  },
  // 关键日程节点
  planStartDate: '2026-12-21',      // 第1周周一（支持任意调整）
  winterBreakStart: '2027-01-10',   // 寒假开始（自动切居家模式）
  winterBreakEnd: '2027-02-22',     // 开学返校（自动切健身房模式）
  manualModeOverride: null,         // null=按日程自动 | 'gym' | 'home'
  // 饮食目标（减脂塑形：微热量缺口 ~450 kcal，高蛋白保肌）
  nutritionTargets: {
    calories: 2200,
    proteinG: 155,
    carbsG: 249,
    fatG: 65,
    waterL: 2.8
  },
  // 声音与体验设置
  settings: {
    theme: 'dark',           // 'dark' | 'light' | 'system'
    soundEnabled: true,
    vibrateEnabled: true,
    soundVolume: 0.65,
    defaultRestSec: 90,
    autoStartTimer: true
  }
};

// 计算 Epley 估算 1RM（针对 5×5 做组重量用保守系数）
export function estimate1RM(weightKg, reps) {
  const w = Number(weightKg) || 0;
  const r = Number(reps) || 0;
  if (w <= 0 || r <= 0) return 0;
  if (r === 1) return Math.round(w * 10) / 10;
  return Math.round((w * (1 + r / 30)) * 10) / 10;
}

// 计算 Mifflin-St Jeor BMR & TDEE
export function calcMetabolism(profile) {
  const w = Number(profile.currentWeightKg) || 76;
  const h = Number(profile.heightCm) || 169;
  const a = Number(profile.age) || 21;
  const bmr = profile.sex === 'female'
    ? 10 * w + 6.25 * h - 5 * a - 161
    : 10 * w + 6.25 * h - 5 * a + 5;
  const tdee = Math.round(bmr * 1.55); // 4-5练 + 偶尔球类
  const cutCalories = Math.round((tdee - 450) / 10) * 10;
  const proteinG = Math.round(w * 2.05);
  const fatG = Math.round(w * 0.85);
  const carbsG = Math.max(120, Math.round((cutCalories - proteinG * 4 - fatG * 9) / 4));
  return { bmr: Math.round(bmr), tdee, cutCalories, proteinG, fatG, carbsG };
}

// 四捨五入到 2.5kg（杠铃实用配重）
export function round25(val) {
  return Math.round(val / 2.5) * 2.5;
}

// 16 周周期化大纲（结合 1/10 寒假与 2/22 开学）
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
    intensityHint: 'RPE 6–7 · 减量30%，熟悉居家小器械',
    focus: '放寒假切换至哑铃/壶铃/弹力带/单杠，让关节与神经充分恢复',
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
    intensityHint: 'RPE 7.5–8.5 · 缩短组休，壶铃爆发与单腿平衡',
    focus: '寒假居家高效减脂，高频引体突破 10–12 次，建立核心与后链耐力',
    volumeMultiplier: 1.05,
    intensityFactor: 1.02,
    repRangeNote: '强调控制离心与爆发向心，适当缩短组间休息'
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
    repRangeNote: '轻快爆发，绝不力竭'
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
// 每个动作均包含 gym（学校健身房）与 home（寒假居家：哑铃/壶铃/弹力带/单杠/瑜伽垫/户外）一对一无缝替换
export const WEEKLY_TEMPLATE = [
  {
    dayOfWeek: 1,
    shortDay: '周一',
    code: 'LOWER-A',
    title: '下肢力量 + 爆发力 A',
    subtitle: '深蹲主项 · 纵跳爆发 · 后链护航',
    type: 'strength',
    estMinutes: 75,
    tags: ['下肢力量', '爆发力', '核心'],
    warmup: ['开合跳/跳绳 2分钟', '髋关节90/90灵活 两侧各10次', '徒手深蹲+停顿 2×8', '臀桥激活 2×12'],
    exercises: [
      {
        id: 'sq_main',
        category: 'main',
        sets: 5,
        reps: '5',
        restSec: 150,
        rpe: '8',
        gym: { name: '杠铃高杠深蹲', equip: '杠铃', cue: '核心绷紧，膝盖对齐脚尖，离心2秒，底部爆发蹬起', weightRule: 'squat5x5' },
        home: { name: '双哑铃/壶铃高脚杯暂停深蹲', equip: '哑铃/壶铃', cue: '底部停顿2秒补偿负荷不足，起身爆发，可加弹力带增阻', fixedNote: '最大可用重量' }
      },
      {
        id: 'jump_exp',
        category: 'power',
        sets: 4,
        reps: '5',
        restSec: 90,
        rpe: '7',
        gym: { name: '跳箱 / 原地高纵跳', equip: '跳箱/平地', cue: '追求每次最高跳跃速度，轻盈落地缓冲，不追求喘', fixedNote: '自重爆发' },
        home: { name: '原地纵跳 / 台阶爆发跳', equip: '徒手/台阶', cue: '摆臂发力充分伸髋，落地静音屈膝缓冲，组间休足', fixedNote: '自重爆发' }
      },
      {
        id: 'rdl_a',
        category: 'accessory',
        sets: 4,
        reps: '8',
        restSec: 90,
        rpe: '8',
        gym: { name: '杠铃罗马尼亚硬拉 (RDL)', equip: '杠铃', cue: '屈髋后推，杠铃贴腿下放至大腿后侧拉紧，臀部发力回正', weightRule: 'rdl' },
        home: { name: '双哑铃/壶铃罗马尼亚硬拉', equip: '哑铃/壶铃', cue: '保持背部平直，慢下3秒放大后链张力', fixedNote: '中等偏重' }
      },
      {
        id: 'pullup_grease_1',
        category: 'back_priority',
        sets: 3,
        reps: '5',
        restSec: 75,
        rpe: '7',
        gym: { name: '引体向上（背部高频技术组）', equip: '单杠', cue: '不力竭！专注沉肩启动、胸口向杠靠拢，为周五冲击高次做神经铺垫', fixedNote: '自重' },
        home: { name: '引体向上（居家高频技术组）', equip: '单杠', cue: '不力竭！全程控制不借力荡腿，慢下2秒', fixedNote: '自重' }
      },
      {
        id: 'core_anti_ext',
        category: 'core',
        sets: 3,
        reps: '12',
        restSec: 60,
        rpe: '8',
        gym: { name: '健腹轮跪姿滚动 / 死虫式负重', equip: '健腹轮/垫', cue: '骨盆微后倾，绝不塌腰，感受腹直肌抗伸展', fixedNote: '自重' },
        home: { name: '瑜伽垫死虫式 / 壶铃平板拖移', equip: '瑜伽垫/壶铃', cue: '下背紧贴垫面，呼吸均匀慢控制', fixedNote: '自重/轻壶铃' }
      }
    ]
  },
  {
    dayOfWeek: 2,
    shortDay: '周二',
    code: 'UPPER-B',
    title: '上肢力量 + 背部强化 B',
    subtitle: '卧推主项 · 引体突破 · 肩袖稳定',
    type: 'strength',
    estMinutes: 75,
    tags: ['上肢推拉', '背部强化', '核心'],
    warmup: ['弹力带肩部绕环 2×12', '弹力带面拉激活 2×15', '肩胛引体向上 2×8', '空杆卧推热身 2×10'],
    exercises: [
      {
        id: 'bp_main',
        category: 'main',
        sets: 5,
        reps: '5',
        restSec: 150,
        rpe: '8',
        gym: { name: '杠铃平板卧推', equip: '杠铃', cue: '沉肩收肩胛，脚蹬地传递力量，触胸微停后爆发推起', weightRule: 'bench5x5' },
        home: { name: '哑铃地板卧推 / 弹力带负重俯卧撑', equip: '哑铃/弹力带', cue: '用弹力带增加顶部阻力，或慢离心3秒+爆发推起', fixedNote: '最大可用重量' }
      },
      {
        id: 'pu_main',
        category: 'back_priority',
        sets: 5,
        reps: '6-8',
        restSec: 120,
        rpe: '8.5',
        gym: { name: '正手宽距引体向上（主项突破）', equip: '单杠', cue: '背部力量强化核心！若后面力竭可补离心慢下3–4秒凑满总次数', fixedNote: '自重/后期负重' },
        home: { name: '正手引体向上（主项突破）', equip: '单杠', cue: '若单组不到6次，用弹力带辅助完成标准全程，绝不半程借力', fixedNote: '自重/弹力带' }
      },
      {
        id: 'row_heavy',
        category: 'back_priority',
        sets: 4,
        reps: '8-10',
        restSec: 90,
        rpe: '8',
        gym: { name: '杠铃俯身划船 / 胸托T杆划船', equip: '杠铃/器械', cue: '手肘贴近躯干向髋部拉，顶峰夹背停顿1秒', weightRule: 'row' },
        home: { name: '单臂哑铃/壶铃支撑划船', equip: '哑铃/壶铃', cue: '微旋躯干拉至腰侧，充分拉伸背阔肌底部', fixedNote: '每侧重量' }
      },
      {
        id: 'facepull',
        category: 'back_priority',
        sets: 3,
        reps: '15',
        restSec: 60,
        rpe: '7.5',
        gym: { name: '绳索面拉（肩后束+外旋）', equip: '龙门架', cue: '拉向额头两侧同时外旋大拇指指向后方，改善圆肩', fixedNote: '轻中重量' },
        home: { name: '弹力带面拉 + YTW 上举', equip: '弹力带', cue: '保持颈部放松，用上背与肩袖发力拉满', fixedNote: '中等弹力带' }
      },
      {
        id: 'carry_b',
        category: 'core',
        sets: 3,
        reps: '40m',
        restSec: 75,
        rpe: '8',
        gym: { name: '双哑铃/壶铃农夫行走', equip: '哑铃/壶铃', cue: '挺胸沉肩，核心锁死，强化握力与侧向稳定（直助引体！）', fixedNote: '双手大重量' },
        home: { name: '单侧壶铃行李箱行走', equip: '壶铃/哑铃', cue: '每侧 20–30 米保持身体绝不歪斜，极强抗侧屈+握力', fixedNote: '单手较重' }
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
        home: { name: '户外 Zone 2 慢跑 / 壶铃低冲击循环', equip: '户外/壶铃', cue: '心率135–152 bpm慢跑35–45分钟；若天气不好改为壶铃+跳绳有氧循环', fixedNote: '记录时长' }
      },
      {
        id: 'mobility_c',
        category: 'mobility',
        sets: 2,
        reps: '60s',
        restSec: 30,
        rpe: '5',
        gym: { name: '胸椎旋转 + 髋屈肌拉伸', equip: '瑜伽垫', cue: '放松昨天上肢与周一深蹲后的紧绷区域', fixedNote: '拉伸放松' },
        home: { name: '瑜伽垫全身流动拉伸', equip: '瑜伽垫', cue: '重点拉伸背阔肌、胸肌、髋屈肌与小腿', fixedNote: '拉伸放松' }
      }
    ]
  },
  {
    dayOfWeek: 4,
    shortDay: '周四',
    code: 'LOWER-C',
    title: '下肢后链 + 敏捷爆发 C',
    subtitle: '硬拉/壶铃摆荡 · 单腿力量 · 核心悬挂',
    type: 'strength',
    estMinutes: 75,
    tags: ['后链力量', '单腿稳定', '敏捷冲刺'],
    warmup: ['慢跑或高抬腿 2分钟', '单腿臀桥 两侧各10次', '侧向滑步 2×10m', '空杆/轻壶铃摆荡 2×10'],
    exercises: [
      {
        id: 'dl_main',
        category: 'main',
        sets: 4,
        reps: '5',
        restSec: 150,
        rpe: '8',
        gym: { name: '传统硬拉 / 六角杠硬拉', equip: '杠铃', cue: '拉直手臂、憋气锁住背阔肌（同时练背！），用腿蹬地启动', weightRule: 'deadlift' },
        home: { name: '爆发壶铃摆荡（重磅）', equip: '壶铃', cue: '每组 15–20 次，纯髋部铰链爆发甩起，不靠手臂抬', fixedNote: '15-20次/组' }
      },
      {
        id: 'bss_c',
        category: 'accessory',
        sets: 3,
        reps: '10/侧',
        restSec: 90,
        rpe: '8',
        gym: { name: '保加利亚分腿蹲', equip: '哑铃/凳', cue: '前倾微加大臀部参与，打磨篮球/羽毛球急停所需的单腿力量', fixedNote: '双手持哑铃' },
        home: { name: '保加利亚分腿蹲 / 反向箭步蹲', equip: '哑铃/沙发', cue: '后脚垫高，控制下落3秒，起身爆发稳定膝关节', fixedNote: '双手持哑铃/壶铃' }
      },
      {
        id: 'ham_c',
        category: 'accessory',
        sets: 3,
        reps: '10-12',
        restSec: 75,
        rpe: '8',
        gym: { name: '俯卧/坐姿腿弯举', equip: '器械', cue: '充分屈膝收紧腘绳肌，预防冲刺与打球拉伤', fixedNote: '中等重量' },
        home: { name: '弹力带腿弯举 / 瑜伽垫滑盘腿弯举', equip: '弹力带/垫', cue: '臀部保持抬起，脚跟匀速拉向臀部再慢放', fixedNote: '慢离心' }
      },
      {
        id: 'sprint_c',
        category: 'power',
        sets: 5,
        reps: '40m',
        restSec: 90,
        rpe: '8',
        gym: { name: '操场加速冲刺 / 战绳冲刺 15s', equip: '操场/战绳', cue: '85%–90% 最大速度（保护脚踝不强行极限），体会运动员弹性', fixedNote: '高爆发' },
        home: { name: '户外加速跑 / 波比高抬腿冲刺 20s', equip: '户外/垫', cue: '85%强度冲刺后走回完全恢复呼吸再做下一组', fixedNote: '高爆发' }
      },
      {
        id: 'hkr_c',
        category: 'core',
        sets: 3,
        reps: '10-12',
        restSec: 60,
        rpe: '8',
        gym: { name: '悬垂举腿（骨盆卷起）', equip: '单杠', cue: '别只抬腿！把尾骨卷向肚脐，同时增强抓握与核心', fixedNote: '自重' },
        home: { name: '单杠悬垂举腿', equip: '单杠', cue: '控速不晃动，若力竭改为屈膝举腿完成', fixedNote: '自重' }
      }
    ]
  },
  {
    dayOfWeek: 5,
    shortDay: '周五',
    code: 'UPPER-D',
    title: '上肢综合 + 背部容量 D',
    subtitle: '垂直推 · 拉背超级组 · 心肺收尾',
    type: 'strength',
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
        home: { name: '单臂/双臂壶铃哑铃实力推', equip: '哑铃/壶铃', cue: '单臂推举可同时榨干核心抗侧屈稳定性', fixedNote: '中等偏重' }
      },
      {
        id: 'lat_d',
        category: 'back_priority',
        sets: 4,
        reps: '10-12',
        restSec: 75,
        rpe: '8.5',
        gym: { name: '反手窄距高位下拉 / 辅助引体', equip: '龙门架/单杠', cue: '彻底挤压背阔肌下沿，顶峰停顿1秒，补足背部总容量', fixedNote: '控制离心' },
        home: { name: '反手引体向上（加弹力带或离心）', equip: '单杠/弹力带', cue: '反手更容易调用二头与背阔下部，力竭后做慢下离心', fixedNote: '凑满目标次数' }
      },
      {
        id: 'inc_push',
        category: 'accessory',
        sets: 3,
        reps: '10',
        restSec: 75,
        rpe: '8',
        gym: { name: '上斜哑铃卧推', equip: '哑铃/上斜凳', cue: '30度角度雕塑上胸与前束衔接，打造立体运动员胸肩线条', fixedNote: '中等重量' },
        home: { name: '击掌/爆发俯卧撑 或 垫高脚俯卧撑', equip: '徒手/垫', cue: '强调上半身爆发推离地面，若累了转为标准慢控俯卧撑', fixedNote: '自重爆发' }
      },
      {
        id: 'rear_d',
        category: 'back_priority',
        sets: 4,
        reps: '15',
        restSec: 60,
        rpe: '8',
        gym: { name: '坐姿绳索划船（宽握拉向胸口）', equip: '龙门架', cue: '专门攻击斜方肌中下部与菱形肌，让背部立体感暴涨', fixedNote: '轻中重量' },
        home: { name: '弹力带高拉 / 俯身哑铃反向飞鸟', equip: '弹力带/哑铃', cue: '肩胛主动向脊柱夹紧，不要耸肩代偿', fixedNote: '高次数泵感' }
      },
      {
        id: 'finisher_d',
        category: 'cardio',
        sets: 4,
        reps: '40s动/20s休',
        restSec: 20,
        rpe: '8.5',
        gym: { name: 'EMOM/Tabata 体能收尾（壶铃摆荡/划船机）', equip: '壶铃/划船机', cue: '4轮高强度收尾拉升燃脂后燃效应，总计仅4分钟', fixedNote: '高燃脂' },
        home: { name: '4轮体能收尾（登山跑 + 壶铃摆荡）', equip: '瑜伽垫/壶铃', cue: '前20秒壶铃摆荡+后20秒快速登山跑，休20秒循环4轮', fixedNote: '高燃脂' }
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
        home: { name: '主动散步 30分钟 + 瑜伽垫拉伸', equip: '户外/瑜伽垫', cue: '空腹记录晨起体重、腰围，去“体态”页上传本周对比照', fixedNote: '恢复日' }
      }
    ]
  }
];

// 根据基准成绩和当前周期系数计算建议重量
export function getSuggestedWeight(exObj, profile, weekNum) {
  if (!exObj || !exObj.weightRule) return null;
  const phase = getPhaseForWeek(weekNum);
  const b = profile.benchmarks || DEFAULT_PROFILE.benchmarks;
  const f = phase.intensityFactor || 1.0;

  let base = 0;
  switch (exObj.weightRule) {
    case 'squat5x5':
      // 第1周从92%基准起，随阶段递增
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

// 额外运动预设（打篮球、羽毛球等灵活抵扣）
export const EXTRA_SPORT_PRESETS = [
  { id: 'basketball', name: '篮球', icon: '🏀', kcalPerHour: 520, lowerImpact: true, tip: '急停跳投对下肢神经消耗较大，若超过60分钟，建议将明日高强度深蹲/硬拉减量1组或调至RPE 7。' },
  { id: 'badminton', name: '羽毛球', icon: '🏸', kcalPerHour: 450, lowerImpact: true, tip: '步伐与挥拍兼顾心肺和肩袖，可完全抵扣本周一次 Zone 2 有氧。' },
  { id: 'run5k', name: '跑步 (5km+)', icon: '🏃', kcalPerHour: 580, lowerImpact: true, tip: '已有效覆盖有氧刺激，注意补充水分、电解质和碳水。' },
  { id: 'swim', name: '游泳', icon: '🏊', kcalPerHour: 500, lowerImpact: false, tip: '低冲击全身心肺训练，对下肢关节极度友好！' },
  { id: 'walk', name: '快走/骑行恢复', icon: '🚶', kcalPerHour: 260, lowerImpact: false, tip: '完美的主动恢复方式，有助于增加非运动消耗（NEAT）。' }
];

// 食堂 & 外卖快捷估算库（点一下即记录，告别繁琐称重）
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

// 根据日期判断当前环境模式（支持手动覆写）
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

// 计算某日期在 16 周周期中属于第几周（1..16；早于开始日期返回0表示准备期，超过16返回16+）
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
  return day === 0 ? 7 : day; // 1=Mon ... 7=Sun
}

export function formatShortDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}
