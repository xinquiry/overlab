import type {
  DisciplineDefinition,
  LevelStationSpec,
  SkillConfig,
  StationState,
} from "../engine/types.ts";

export interface InstrumentManualRecipe {
  inputNames: string[];
  outputName: string;
  how: string;
  why: string;
}

export interface InstrumentManualHazard {
  name: string;
  warning: string;
}

export interface InstrumentManualIoFlow {
  inputs: { id: string; name: string; toxic?: boolean }[];
  output: { id: string; name: string };
}

export interface InstrumentManualWarning {
  kind: "fire" | "toxic" | "warn";
  text: string;
}

export interface InstrumentManual {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  brief: string;
  accentColor?: string;
  actionBadge: { key: string; text: string };
  ioFlows?: InstrumentManualIoFlow[];
  warnings?: InstrumentManualWarning[];
  canRinse?: boolean;
  /** @deprecated Kept optional during Phase 2 UI cleanup; never populated */
  assetValue?: number;
  summary: string;
  steps: string[];
  recipes?: InstrumentManualRecipe[];
  hazards?: InstrumentManualHazard[];
  tips?: string[];
  stationId?: string;
  stockInfo?: {
    stock: number;
    maxStock: number;
  };
}

interface ProcessorProfile {
  subtitle: string;
  brief: string;
  summary: string;
  tips: string[];
}

const PROCESSOR_PROFILES: Record<string, ProcessorProfile> = {
  extractor: {
    subtitle: "Liquid-Liquid Extraction Stand · 玻璃分液漏斗",
    brief: "乙酸乙酯液液分层，控阀提取有机相",
    summary:
      "向粗反应液加入不与水互溶的乙酸乙酯，经振摇放气与静置分层，利用分配系数差异将目标有机产物高效萃取至有机相。",
    tips: [
      "待两相界面清晰降至玻璃旋塞处时按 E 触发控阀分液，可显著缩短纯化耗时。",
      "严禁向分液漏斗加入与水完全互溶的无水乙醇，否则会破坏分层并放热冲料。",
    ],
  },
  rotavap: {
    subtitle: "Vacuum Rotary Evaporator · 减压旋转蒸发仪",
    brief: "需开排风 · 减压浓缩析晶防暴沸",
    summary:
      "在排风保护下减压降低有机溶剂沸点，并通过水浴加热与烧瓶旋转增大液膜面积，温和浓缩高纯萃取液并析出结晶。",
    tips: [
      "启动前务必先开启「通风橱排风」；长按调节真空度进绿区松开，拉升过急会引发真实减压暴沸（Bumping）。",
      "纯无水乙醇空蒸不会爆炸但会造成溶剂溢洒浪费；结晶析出后须及时取出，防止干烧起火。",
    ],
  },
  photoreactor: {
    subtitle: "Blue-Violet Photoredox Reactor · 蓝紫光催化反应器",
    brief: "蓝紫光激发催化，常温温和合成",
    summary: "通过高通量窄波段蓝紫光激发光敏催化剂，在常温温和条件下驱动单电子转移光氧化还原合成。",
    tips: [
      "投入高纯萃取液与光敏催化剂后，连按 E 或点击 3 次提升光照通量加速催化。",
      "严禁将低闪点无水乙醇或乙酸乙酯直接倒入高功率发热光腔，以免蒸汽闪燃起火。",
    ],
  },
  stirrer: {
    subtitle: "Heated Reflux Magnetic Stirrer · 加热回流搅拌台",
    brief: "需开排风 · 加热回流促进酸醇酯化",
    summary:
      "结合温控加热板与磁力搅拌转子，在通风橱排风保护下持续强化粗合成液与无水乙醇的加热回流酯化。",
    tips: [
      "启动前先开启「通风橱排风」避免 VOC 外逸；运转期间连按 E 或点击 3 次可加速完成。",
      "成酯后应及时移离热台，防止挥发性醇酯蒸汽在干烧热板上起火。",
    ],
  },
  furnace: {
    subtitle: "1200℃ High-Temperature Muffle Furnace · 马弗烧结炉",
    brief: "1200℃固相烧结，金属火须用黄沙",
    summary:
      "位于 4.8m 挑高烧结车间的耐火高温炉，对 YBCO 陶瓷前驱粉执行高温固相烧结与富氧退火以获得致密超导陶瓷坯。",
    tips: [
      "按住调节升温斜率至绿区松开；飞温过烧会引发高温金属火，须用消防砂桶黄沙覆盖扑灭。",
      "严禁向高温炉膛倒入 -196℃ 液氮；烧结成品须待冷却退火后再送入液氮杜瓦做超导验证。",
    ],
  },
  cryo_dewar: {
    subtitle: "-196℃ Meissner Superconductivity Dewar · 液氮超导杜瓦",
    brief: "液氮验证迈斯纳悬浮，现场签发报告",
    summary:
      "双层高真空绝热液氮杜瓦，将退火冷却后的 YBCO 烧结陶瓷坯降至临界温度以下，现场观测稳定迈斯纳磁悬浮并签收报告。",
    tips: [
      "投入烧结陶瓷坯与液氮冷媒完成测磁验证后，空手按 E 即可直接签发超导悬浮验证报告。",
      "请勿将未烧结常温前驱粉直接倒入液氮，以免剧烈沸腾喷霜。",
    ],
  },
  glovebox: {
    subtitle: "Dual-Port Inert Argon Glovebox · 双口氩气手套箱",
    brief: "需开氩气总阀 · 惰性气氛稀土压锭",
    summary:
      "维持水氧含量低于 1 ppm 的高纯氩气密闭正压箱体，专用于水氧敏感稀土掺杂剂与前驱粉的混匀冷压成型。",
    tips: [
      "装料前务必先开启「氩气保护总阀」，防止稀土暴露氧化；连按 E ×3 可加速惰气置换压锭。",
      "稀土掺杂剂若误投手套箱外会引发 D 类活泼金属火，CO₂ 无效，须用消防砂桶黄沙扑灭。",
    ],
  },
  plasma: {
    subtitle: "Low-Pressure RF Plasma Cleaner · 射频等离子表面处理机",
    brief: "低压射频表面活化，严禁注入液氮",
    summary:
      "在低压工艺气体真空腔内激发高频射频等离子辉光，对稀土掺杂锭执行低温表面改性活化以制备高发光效率闪烁陶瓷。",
    tips: [
      "仅需投入稀土掺杂锭并连按 E ×3 提升射频功率即可活化；无需且严禁向真空腔倒入液氮。",
      "活化完成后须及时取出，持续射频轰击会导致匹配器过热起火。",
    ],
  },
  centrifuge: {
    subtitle: "4℃ Refrigerated High-Speed Centrifuge · 冷冻高速离心机",
    brief: "装料后空手配平启动，4℃离心沉降",
    summary:
      "4℃ 恒温高速冷冻离心机，用于快速沉降活体菌液得到高纯菌体沉淀，转子启动前必须完成对称配平。",
    tips: [
      "投入活体菌液后仪器会暂停等待配平，空手按 E 放入对称配平管即可合盖启动离心。",
      "切勿将微量荧光引物单管误放高速转子，否则失衡震动会引发破裂溅射。",
    ],
  },
  pipettor: {
    subtitle: "Automated Nucleic Acid Extractor · 自动移液核酸提取站",
    brief: "需开层流 · 沉淀裂解纯化核酸模板",
    summary:
      "置于二级生物安全柜层流保护下的多道自动移液工作站，对离心菌体沉淀执行裂解纯化分装，输出标准核酸模板微孔板。",
    tips: [
      "启动前先开启「生物安全柜层流」防气溶胶扩散；连按 E ×3 可提速提取流程。",
      "必须先经离心机收集菌体沉淀，再搭配裂解纯化液制备高纯核酸模板。",
    ],
  },
  qpcr: {
    subtitle: "Real-Time Quantitative PCR Cycler · 实时定量 qPCR 仪",
    brief: "热循环扩增，产物严禁逆向带回前区",
    summary:
      "位于独立扩增与暗箱成像间的实时定量 PCR 仪，精准升降温扩增核酸模板，完成后自动切入 4℃ 保温不燃。",
    tips: [
      "扩增产出的 PCR 产物仅限扩增间内入库或送凝胶成像暗箱，严禁逆向带回准备间或制备间！",
      "未裂解活菌液或裂解缓冲液不可直接投入热循环模块，否则会引发严重气溶胶发泡污染。",
    ],
  },
  imager: {
    subtitle: "Fluorescence Gel Doc Darkbox · 凝胶荧光成像暗箱",
    brief: "暗箱激发 PCR 产物，现场签发报告",
    summary:
      "全遮光多波段激发凝胶荧光成像暗箱，针对 PCR 扩增产物扫描确认 420 bp 目标荧光条带并现场签发检定报告。",
    tips: [
      "投入扩增产物并完成对焦曝光后，空手按 E 直接签发荧光条带检定报告。",
      "严禁将裂解缓冲液溅入暗箱滤光模组，导电液体渗漏会引发短路起火。",
    ],
  },
  hplc: {
    subtitle: "Preparative Modular HPLC · 模块化制备液相色谱",
    brief: "高压梯度洗脱，制备高纯单体馏分",
    summary:
      "通过高压梯度洗脱按极性分离未知原样中的杂质与高沸组分，制备高纯色谱单体馏分供下游核磁与气相分析。",
    tips: [
      "洗脱峰指针进入绿区时精准切峰，可快速收集合格的色谱纯馏分。",
      "切勿向反相 HPLC 高压泵头误注氘代氯仿，否则会引发不互溶气蚀冲料。",
    ],
  },
  ftir: {
    subtitle: "ATR-FTIR Spectrometer · 衰减全反射红外光谱仪",
    brief: "原样直接压砧扫描，现场签发报告",
    summary:
      "采用金刚石 ATR 压砧直接压紧未知原样即可秒级采集官能团红外指纹峰，无需液态内标，现场直接签收检测报告。",
    tips: [
      "投入未知原样后连按 E ×3 压紧金刚石压砧加速扫描，完成后空手按 E 签发红外报告。",
      "避免向开放式 ATR 晶体滴加高挥发氘代氯仿，以免溶胀密封垫圈。",
    ],
  },
  nmr: {
    subtitle: "High-Field Shielded NMR Spectrometer · 强磁核磁共振仪",
    brief: "强磁室禁带铁磁 · 现场签发核磁谱",
    summary:
      "安放于独立强磁屏蔽室的核磁共振波谱仪，以氘代氯仿锁场解析色谱纯馏分分子骨架，完成后直接签发 ¹H NMR 报告。",
    tips: [
      "严禁携带钢制 CO₂ 灭火器等任何铁磁物体进入核磁屏蔽室，否则钢瓶会被强磁场瞬间吸飞撞击磁体！",
      "未纯化粗原样含顺磁杂质，会造成氘锁失锁与探头污染；仅可投入 HPLC 纯馏分与氘代溶剂。",
    ],
  },
  gc_gantry: {
    subtitle: "Overhead Gantry GC-FID · 龙门自动进样气相色谱",
    brief: "300℃程序升温定量，现场签发报告",
    summary:
      "顶置龙门自动进样气相色谱仪，在 300℃ 程序升温毛细管柱中经内标法精准定量纯馏分纯度，完成后直接签收报告。",
    tips: [
      "长按控制柱温箱程序升温至绿区松开，超温或高温久置滞留会引发固定相起火。",
      "未纯化高沸原样禁止进样，以免在 300℃ 汽化室碳化堵塞并引发载气尾气闪燃。",
    ],
  },
};

const PROP_MANUALS: Record<string, InstrumentManual> = {
  lab_sink: {
    id: "prop:lab_sink",
    title: "实验水槽与洗眼台",
    subtitle: "Laboratory Sink & Emergency Eyewash Station",
    category: "公共实验设施",
    brief: "应急洗眼冲洗，即时灭火解毒回血",
    accentColor: "#0ea5e9",
    actionBadge: { key: "点击 / E", text: "灭火解毒回血" },
    warnings: [{ kind: "warn", text: "严禁直排危险废液" }],
    canRinse: true,
    summary:
      "位于实验室门口附近的标准给排水清洗台，集成鹅颈纯水龙头与双喷头紧急洗眼器，用于实验前后规范洗手、冲洗器皿及化学溅射应急冲洗。",
    steps: [
      "灼烧或中毒时走近水槽点击「立即冲洗」或按 E，可瞬间清除负面状态并恢复 100% 生命。",
      "清洗玻璃器皿时先倒净残留废液至危废桶，再用自来水与去离子水逐级漂洗。",
      "若眼部不慎接触酸碱或有机试剂，立即推开洗眼器防尘盖持续睁眼冲洗至少 15 分钟。",
    ],
    hazards: [
      {
        name: "严禁直排危险废液",
        warning: "有机溶剂、重金属盐、强酸强碱与未灭活菌液严禁倒入水槽下水道，须分类投入危废桶。",
      },
    ],
    tips: ["日常实验请保持水槽周边通道畅通，切勿在洗眼台前堆放试剂瓶或纸箱。"],
  },
  analytical_balance: {
    id: "prop:analytical_balance",
    title: "精密分析天平",
    subtitle: "0.01 mg Analytical Balance · 十万分之一电子天平",
    category: "公共实验设施",
    brief: "十万分之一天平，防风精密称量",
    accentColor: "#38bdf8",
    actionBadge: { key: "按 G", text: "轻放样品于周边台面" },
    warnings: [{ kind: "warn", text: "防风防震，严禁超载" }],
    summary:
      "配备三面滑动玻璃防风罩与内置自动校准砝码的高精度电磁力平衡天平，用于微量试剂、催化剂与标准品的精准定量称量。",
    steps: [
      "称量前检查水平气泡居中，预热完成后按去皮（TARE）键归零。",
      "轻开侧门放入称量纸或称量舟，用洁净药匙缓慢取样后关闭防风罩等待读数稳定。",
      "称量完毕及时清理称盘内外散落粉末，严禁直接将腐蚀性或炽热容器置于秤盘。",
    ],
    hazards: [
      {
        name: "气流与震动干扰",
        warning: "防风罩未关闭或台面剧烈震动会导致读数漂移；超载重压会永久损伤称重传感器。",
      },
    ],
    tips: ["按 G 键可将手中样品精准轻放于周边防震台面上，按 R 键微调摆放朝向。"],
  },
  fume_hood: {
    id: "prop:fume_hood",
    title: "通风橱",
    subtitle: "Variable Air Volume Chemical Fume Hood · 负压排风柜",
    category: "安全设施",
    brief: "负压排风防护，排出挥发毒气",
    accentColor: "#14b8a6",
    actionBadge: { key: "通风防护", text: "保持视窗安全高度" },
    warnings: [{ kind: "toxic", text: "未开排风会触发 VOC 警报" }],
    summary:
      "通过顶部变频风机维持稳定面风速（约 0.5 m/s）的局部负压排风设施，用于安全操作易挥发有机溶剂、刺激性气体及加热回流/旋蒸实验。",
    steps: [
      "操作前确认已开启「通风橱排风开关」，并将玻璃视窗降至安全标线（约 45 cm）以下。",
      "将挥发性试剂与反应装置置于距前沿至少 15 cm 的深度区域，避免气流扰动外逸。",
      "实验结束后清空台面杂物并将视窗拉至最低位置，保障舱内负压安全。",
    ],
    hazards: [
      {
        name: "视窗过高与逆流风险",
        warning: "未开启排风或视窗拉得过高会导致有毒或易燃有机蒸汽逸散至实验室空气中。",
      },
    ],
    tips: ["切勿将头伸入通风橱视窗内部观察反应，也不要在排风口前堆放高大瓶罐阻挡导流板。"],
  },
  refrigerator: {
    id: "prop:refrigerator",
    title: "实验室冷藏柜",
    subtitle: "2–8℃ Explosion-Proof Lab Refrigerator · 试剂冷藏柜",
    category: "公共实验设施",
    brief: "2-8℃防爆冷藏，避光保存试剂",
    accentColor: "#38bdf8",
    actionBadge: { key: "低温存储", text: "随取随关防温漂" },
    warnings: [{ kind: "toxic", text: "严禁存放食品饮料" }],
    summary:
      "专为科研试剂设计的 2–8℃ 恒温防爆冷藏柜，内腔无火花电气触点，用于避光保存对热敏感的缓冲液、培养基、酶试剂及标准液。",
    steps: [
      "入柜前确认试剂瓶盖拧紧、标签完整清晰（品名、浓度、配制日期与责任人）。",
      "按分区托盘分类存放，避免酸碱或挥发性有机试剂混放，缩短开门时间以防温漂。",
      "取出低温试剂后待其回温至室温再开瓶，防止空气水汽冷凝污染瓶内样品。",
    ],
    hazards: [
      {
        name: "严禁存放饮食",
        warning: "实验室冷藏柜绝对禁止存放任何食品、饮料或个人物品，以防交叉误食中毒。",
      },
    ],
    tips: ["定期检查柜门密封条与温显曲线，发现结霜过厚或超温报警请立即上报。"],
  },
  ult_freezer: {
    id: "prop:ult_freezer",
    title: "-80℃ 超低温冰箱",
    subtitle: "-80℃ Ultra-Low Temperature Freezer · 深冷样本库",
    category: "公共实验设施",
    brief: "-80℃深冷样本库，长期冻存样本",
    accentColor: "#0284c7",
    actionBadge: { key: "深冷防护", text: "戴防冻手套快速存取" },
    warnings: [{ kind: "warn", text: "裸手触碰极易瞬间冻伤" }],
    summary:
      "采用复叠式双级压缩机制冷系统的 -80℃ 超低温立式冰箱，配备多层独立内门以减少冷量流失，用于菌种甘油管、核酸与蛋白样本的长期冻存。",
    steps: [
      "取放冻存盒前务必佩戴耐低温防冻手套，提前明确样本架位以将开门时间控制在 30 秒内。",
      "仅打开对应隔层的独立小内门，取完样品后迅速扣紧内门与主门锁扣。",
      "确保所有冻存管选用耐超低温材质并旋紧防漏，防止液相残留冻胀爆管。",
    ],
    hazards: [
      {
        name: "极低温冻伤风险",
        warning: "-80℃ 金属冻存架裸手触碰会瞬间粘连并造成严重皮肤冻伤，严禁徒手接触。",
      },
    ],
    tips: ["频繁长时间开门会导致门封结冰难以闭合，并引起箱内样本反复冻融失活。"],
  },
  biosafety_cabinet: {
    id: "prop:biosafety_cabinet",
    title: "二级生物安全柜",
    subtitle: "Class II A2 Biosafety Cabinet · HEPA 层流防护柜",
    category: "安全设施",
    brief: "HEPA层流屏障，防气溶胶污染",
    accentColor: "#10b981",
    actionBadge: { key: "无菌操作", text: "开启层流再提取核酸" },
    warnings: [{ kind: "fire", text: "柜内严禁使用明火" }],
    summary:
      "通过高效空气过滤器（HEPA）形成垂直洁净层流与前窗气幕屏障，同时保护操作人员、生物样本与实验室环境免受气溶胶污染。",
    steps: [
      "操作前先开启「生物安全柜层流」自净，并用 75% 乙醇擦拭不锈钢工作台面与物品外表面。",
      "按「洁净区 → 操作区 → 污染区」自左向右有序摆放耗材，手臂缓进缓出避免扰乱气幕。",
      "操作完毕先喷洒消毒剂清理台面，再让风机空转吹扫并按需开启紫外灭菌灯（人离场后）。",
    ],
    hazards: [
      {
        name: "严禁在柜内使用明火",
        warning: "酒精灯明火会破坏层流气幕并可能引燃 HEPA 滤膜，且紫外灯开启时严禁直视。",
      },
    ],
    tips: ["切勿用纸巾或微孔板盒遮挡前侧及后侧回风栅格，否则会破坏负压防护屏障。"],
  },
  co2_incubator: {
    id: "prop:co2_incubator",
    title: "CO₂ 细胞培养箱",
    subtitle: "37℃ / 5% CO₂ Humidified Incubator · 恒温二氧化碳培养箱",
    category: "公共实验设施",
    brief: "37℃/5%CO₂恒温，活体细胞培养",
    accentColor: "#10b981",
    actionBadge: { key: "恒温培养", text: "减少开门防污染" },
    warnings: [{ kind: "toxic", text: "浑浊污染须立即灭菌" }],
    summary:
      "精密维持 37.0℃ 恒温、5.0% CO₂ 气体浓度与饱和湿度的无菌密闭箱体，通过碳酸氢盐缓冲体系稳定培养基 pH，支撑活体细胞与微生物稳定增殖。",
    steps: [
      "开启外门前确认红外 CO₂ 浓度与温度读数正常，轻开玻璃内门快速放入培养皿或微孔板。",
      "培养容器进入前用 75% 乙醇喷拭外壁，放置平整避免培养基浸湿透气滤膜盖。",
      "定期检查底部无菌增湿水盘液位，及时补充灭菌超纯水防止干涸污染。",
    ],
    hazards: [
      {
        name: "微生物交叉污染",
        warning: "一旦发现培养基浑浊变黄或霉斑，须立即密封移出并对箱腔执行高温湿热灭菌。",
      },
    ],
    tips: ["尽量减少单次开关门频次，让箱内温湿度与 CO₂ 浓度迅速恢复稳态。"],
  },
  plate_hotel: {
    id: "prop:plate_hotel",
    title: "自动微孔板堆栈",
    subtitle: "Automated Microplate Hotel · 高通量板位调度塔",
    category: "中控与物流设施",
    brief: "自动微孔板堆栈，机械臂调度塔",
    accentColor: "#3b82f6",
    actionBadge: { key: "自动调度", text: "配合中转台协同分流" },
    warnings: [{ kind: "warn", text: "夹爪运动区勿伸手" }],
    summary:
      "多层精密定位微孔板暂存塔，内置标准化 SBS 板槽位与条码读取通道，与协作机械臂联动实现 96/384 孔板的高通量自动化调度。",
    steps: [
      "确认微孔板封膜平整且无翘边，按 A1 孔位标识方向滑入指定堆栈层槽。",
      "确认条码朝向扫描窗口，避免叠放过高或倾斜卡滞影响机械臂夹爪取板。",
      "取放板件前等待机械臂回到安全待机位，切勿在夹爪运动路径内伸手干预。",
    ],
    hazards: [
      {
        name: "机械臂夹伤与卡板",
        warning: "板槽未推入到位会导致机械臂抓取偏斜甩板，引发样品泼洒与停机报警。",
      },
    ],
    tips: ["配合中央机械臂中转台使用时，系统会自动将合适样品分流至空闲分析仪器。"],
  },
  gas_cylinder: {
    id: "prop:gas_cylinder",
    title: "惰性保护气瓶组",
    subtitle: "High-Purity Argon / Nitrogen Cylinders · 高压特种钢瓶组",
    category: "安全设施",
    brief: "高纯氩/氮气瓶组，惰性保护供气",
    accentColor: "#f59e0b",
    actionBadge: { key: "气源管理", text: "先开氩气总阀供气" },
    warnings: [{ kind: "fire", text: "防倾倒撞击，防缺氧窒息" }],
    summary:
      "为手套箱、气相色谱与惰性反应体系提供高纯氩气（Ar）或氮气（N₂）气源，配有双表减压阀、防倾倒双链固定架及泄漏监测报警器。",
    steps: [
      "供气前检查钢瓶防倾倒锁链牢固，确认减压阀调压手柄处于完全旋松状态后再缓开总阀。",
      "观察高压表余压（低于 0.5 MPa 须留余压更换，严禁用尽），再顺时针微调低压输出压力。",
      "停气时先关闭气瓶总阀，放空管路余压后再旋松减压阀手柄。",
    ],
    hazards: [
      {
        name: "高压倾倒与窒息风险",
        warning: "高压钢瓶撞击断阀会如火箭般飞射；密闭空间大量泄漏惰性气体会引发缺氧窒息。",
      },
    ],
    tips: ["切勿向气瓶区域抛掷玻璃器皿或硬物，严禁私自拆卸带压减压阀。"],
  },
  fire_sand_bucket: {
    id: "prop:fire_sand_bucket",
    title: "消防砂桶",
    subtitle: "Dry Fire-Fighting Sand Bucket · D 类金属火专用灭火砂",
    category: "安全设施",
    brief: "干燥应急消防黄沙，专灭活泼金属火",
    accentColor: "#d97706",
    actionBadge: { key: "E取 · 左键/Q扑灭", text: "覆盖扑灭金属/高温火" },
    warnings: [{ kind: "fire", text: "活泼金属火严禁用水或CO₂" }],
    summary:
      "盛装干燥洁净细砂的专用应急消防设施，通过物理覆盖隔绝空气并吸热，专用于扑灭稀土活泼金属、高温炉膛等 CO₂ 无法扑灭的 D 类火情。",
    steps: [
      "发生稀土活泼金属火或马弗炉高温火情时，空手靠近消防砂桶按 E 舀取干燥黄沙。",
      "靠近起火仪器按 E、左键或 Q 将黄沙均匀覆盖在火源上，隔绝氧气迅速扑灭。",
      "火情解除后将剩余黄沙放回砂桶，待温度彻底降至安全范围后再清理现场。",
    ],
    hazards: [
      {
        name: "严禁受潮结块或混入杂物",
        warning: "潮湿消防砂接触高温金属会引发蒸汽喷溅，日常切勿向砂桶内丢弃纸巾或垃圾。",
      },
    ],
    tips: ["普通有机溶剂与电路起火优先用 CO₂ 灭火器；活泼金属火必须改用干燥消防黄沙！"],
  },
};

export const PROP_MANUAL_IDS = Object.keys(PROP_MANUALS);

function describeSkillStep(skill: SkillConfig): string {
  if (skill.kind === "window") {
    return `仪控加速（${skill.verb}）：仪器运转时走近观察指针，进入绿区瞬间按 E 或点击，直接完成当前工序。${skill.hint}`;
  }
  if (skill.kind === "mash") {
    return `仪控加速（${skill.verb}）：运转期间空手靠近连续按 E 或点击 ${skill.taps} 次，立即拉满效率完成工序。${skill.hint}`;
  }
  return `仪控加速（${skill.verb}）：运转期间空手靠近长按 E 或鼠标左键蓄力，待指示针进入绿区后及时松开（切勿拉爆过载）。${skill.hint}`;
}

function skillActionBadge(skill: SkillConfig | undefined): { key: string; text: string } {
  if (!skill) return { key: "E", text: "装料 / 取样签收" };
  if (skill.kind === "window") {
    return { key: "看准 E", text: `绿区触发${skill.verb}` };
  }
  if (skill.kind === "mash") {
    return { key: `连按 E ×${skill.taps}`, text: `加速${skill.verb}` };
  }
  return { key: "长按 E", text: "进绿区松开" };
}

function buildCompactWarnings(
  discipline: DisciplineDefinition,
  hazards: readonly DisciplineDefinition["hazards"][number][],
  hasVolatile: boolean,
  requiresSafety: boolean,
  requiresBalance: boolean,
): InstrumentManualWarning[] {
  const warnings: InstrumentManualWarning[] = [];
  const pushUnique = (w: InstrumentManualWarning) => {
    if (warnings.length >= 2) return;
    if (!warnings.some((x) => x.text === w.text)) warnings.push(w);
  };

  if (requiresSafety) {
    pushUnique({ kind: "warn", text: "启动前须先开启安全联锁" });
  }
  if (requiresBalance) {
    pushUnique({ kind: "warn", text: "装料后须空手对称配平" });
  }

  for (const h of hazards) {
    if (h.trigger.kind === "wrong_input" && h.trigger.item) {
      const badName = discipline.items[h.trigger.item]?.name ?? h.trigger.item;
      const isFire = h.effect === "explosion" || h.effect === "fire" || h.startsFire;
      const tag = h.fireKind === "metal" ? "金属火" : isFire ? "起火" : "异常";
      pushUnique({
        kind: isFire ? "fire" : "toxic",
        text: `禁投${badName}（${tag}）`,
      });
    } else if (h.trigger.kind === "overheat") {
      const isFire = h.effect === "fire" || h.startsFire;
      pushUnique({
        kind: isFire ? "fire" : "warn",
        text: isFire ? "拉过红区会过热起火" : "拉过红区会暴沸/失锁",
      });
    }
  }

  if (hasVolatile) {
    pushUnique({ kind: "fire", text: "成品久置会干烧起火" });
  }
  if (warnings.length === 0) {
    pushUnique({ kind: "warn", text: "按配方规范投料，禁砸器皿" });
  }
  return warnings;
}

export function getStationManual(
  spec: LevelStationSpec,
  discipline: DisciplineDefinition,
  station?: StationState,
): InstrumentManual {
  const itemName = (id: string) => discipline.items[id]?.name ?? id;

  if (spec.kind === "processor") {
    const stType = spec.stationType ?? spec.id;
    const profile = PROCESSOR_PROFILES[stType];
    const matchingRecipes = Object.values(discipline.recipes).filter(
      (r) => r.stationType === stType,
    );
    const skill = discipline.stationSkills[stType];
    const matchingHazards = discipline.hazards.filter((h) => {
      if (h.trigger.stationType) return h.trigger.stationType === stType;
      return h.trigger.kind === "wrong_input";
    });

    const recipes: InstrumentManualRecipe[] = matchingRecipes.map((r) => ({
      inputNames: r.inputs.map(itemName),
      outputName: itemName(r.output),
      how: r.how,
      why: r.why,
    }));

    const ioFlows: InstrumentManualIoFlow[] = matchingRecipes.map((r) => ({
      inputs: r.inputs.map((id) => ({
        id,
        name: itemName(id),
        toxic: Boolean(discipline.items[id]?.toxic),
      })),
      output: { id: r.output, name: itemName(r.output) },
    }));

    const hasSafety = matchingRecipes.some((r) => Boolean(r.requiresSafetyStation));
    const hasBalance = matchingRecipes.some((r) => Boolean(r.requiresBalance));
    const hasAnalysis = matchingRecipes.some((r) => r.mode === "analysis");
    const hasVolatile = matchingRecipes.some((r) => r.volatile);

    const steps: string[] = [];
    if (hasSafety) {
      steps.push("安全前置：启动工艺前请先开启同区对应的安全联锁开关，防止挥发暴露或氧化警报。");
    }
    if (recipes.length > 0) {
      const recipeSummary = recipes
        .map((r) => `${r.inputNames.join(" ＋ ")} → ${r.outputName}`)
        .join("；");
      steps.push(`装料启动：依次携带对应原料靠近并按 E（或左键/抛投）投入：${recipeSummary}。`);
    } else {
      steps.push("装料启动：携带匹配试剂靠近并按 E 或左键投入反应腔。");
    }

    if (hasBalance) {
      steps.push("对称配平：样品装入后转子暂停待命，须空手按 E 放入对称配平管并合盖启动。");
    }

    if (skill) {
      steps.push(describeSkillStep(skill));
    } else {
      steps.push("等待处理进度条走完，指示灯转绿后即可取样或签收。");
    }

    steps.push(
      hasAnalysis
        ? "现场签发：检测分析完成后空手按 E 即可直接在仪器上签发检测报告，无需手捧样品送往交付台。"
        : hasVolatile
          ? "及时出料：加工完成后请空手按 E 尽快取走成品；该仪器产物具过热风险，久置会引发干烧起火。"
          : "取走成品：加工完成后空手按 E 取走样品，按实验清单交付或送往下一道工序。",
    );

    const hazards: InstrumentManualHazard[] =
      matchingHazards.length > 0
        ? matchingHazards.map((h) => ({
            name: h.name,
            warning: `${h.description}（原理：${h.scienceNote}）`,
          }))
        : [
            {
              name: "精密仪器防护警示",
              warning: `请按配方规范投料，严禁向运行中的${spec.label}抛掷器皿或误投不相容试剂，以免引发安全警报。`,
            },
          ];

    const warnings = buildCompactWarnings(
      discipline,
      matchingHazards,
      hasVolatile,
      hasSafety,
      hasBalance,
    );

    return {
      id: `station:${spec.id}`,
      stationId: spec.id,
      title: spec.label,
      subtitle: profile?.subtitle ?? `${discipline.name} · 精密处理仪器`,
      category: "精密处理仪器",
      brief: profile?.brief ?? `${spec.label}精密反应工位`,
      accentColor: spec.tint ?? discipline.accentColor,
      actionBadge: skillActionBadge(skill),
      ioFlows: ioFlows.length > 0 ? ioFlows : undefined,
      warnings: warnings.length > 0 ? warnings : undefined,
      summary:
        profile?.summary ??
        `${spec.label}是${discipline.name}的核心处理工位，用于将前驱试剂按标准工艺转化为目标产物或分析报告。`,
      steps,
      recipes: recipes.length > 0 ? recipes : undefined,
      hazards: hazards.length > 0 ? hazards : undefined,
      tips: profile?.tips ?? ["空手靠近运转中的仪器可触发仪控加速；也可按 F 远程精准抛投装料。"],
    };
  }

  if (spec.kind === "safety_control") {
    const label = spec.safetyLabel ?? spec.label;
    const isOn = station ? station.safetyEnabled : Boolean(spec.initialSafetyEnabled);
    const protectedRecipes = Object.values(discipline.recipes).filter(
      (r) => r.requiresSafetyStation === spec.id,
    );
    const protectedNames = protectedRecipes.map((r) => itemName(r.output)).join("、");

    return {
      id: `station:${spec.id}`,
      stationId: spec.id,
      title: spec.label,
      subtitle: `Lab Safety Interlock Control · 安全联锁总控（当前：${isOn ? "已开启" : "未开启"}）`,
      category: "安全设施",
      brief: "安全联锁开关，启动工艺前务必先开",
      accentColor: spec.tint ?? "#14b8a6",
      actionBadge: { key: "E", text: isOn ? "已开启 · 按 E 切换" : "未开启 · 按 E 开启" },
      warnings: [{ kind: "toxic", text: "未开启直接启动会触发警报" }],
      summary: `控制「${label}」运行状态的实验室安全联锁开关${protectedNames ? `（保护工艺：${protectedNames}）` : ""}。无论空手或手持器皿均可直接按 E 一键切换。`,
      steps: [
        `靠近本安全控制面板按 E 即可将「${label}」切换为开启状态（绿色指示灯亮起）。`,
        "启动受控反应或核酸提取前务必确认联锁已开启，否则会立即触发挥发暴露/氧化安全警报并造成人员暴露扣血。",
        "即使手中正拿着试剂瓶或工具，也可顺手按 E 切换开关，无需先放下器皿。",
      ],
      tips: ["开局第一步顺手开启同区安全联锁开关，可确保后续全部 5 项实验零警报通过。"],
    };
  }

  if (spec.kind === "sand_bucket") {
    const maxStock = station?.maxStock ?? spec.initialStock ?? 6;
    const currentStock = station?.stock ?? maxStock;
    return {
      id: `station:${spec.id}`,
      stationId: spec.id,
      title: spec.label,
      subtitle: "Dry Fire-Fighting Sand Bucket · D 类金属火专用灭火砂",
      category: "安全设施",
      brief: "干燥消防黄沙，专灭金属火与高温火",
      accentColor: spec.tint ?? "#d97706",
      actionBadge: { key: "E取放 · 左键/Q扑灭", text: "舀取黄沙覆盖扑灭" },
      stockInfo: { stock: currentStock, maxStock },
      warnings: [
        { kind: "fire", text: "稀土金属火 CO₂ 无效必用黄沙" },
        { kind: "warn", text: "亦可覆盖扑灭常规化学火情" },
      ],
      summary:
        "盛装干燥洁净细砂的应急灭火设施，专用于扑救稀土掺杂剂自燃或马弗炉飞温引发的 D 类活泼金属/高温火情（CO₂ 灭火器对此类火情无效）。",
      steps: [
        `金属火情发生时先空手靠近消防砂桶，按 E 舀取一铲干燥消防黄沙（当前余量 ${currentStock}/${maxStock}）。`,
        "奔赴起火仪器旁按 E、左键或 Q 将黄沙覆盖至火源，物理隔绝氧气瞬间扑灭金属火。",
        "也可用于扑灭普通化学火情；使用完毕若仍有余沙，可回到砂桶按 E 放回。",
      ],
      hazards: [
        {
          name: "CO₂ 灭火器对活泼金属火无效",
          warning: "活泼稀土金属在高温下会与二氧化碳发生反应助燃，误喷 CO₂ 无法扑灭火势。",
        },
      ],
      tips: ["烧结车间同时配备了消防砂桶与 CO₂ 灭火器，请根据火情类型选择正确灭火介质。"],
    };
  }

  if (spec.kind === "source") {
    const itemId = spec.providesItem ?? spec.id;
    const reagentName = itemName(itemId);
    const isToxic = Boolean(discipline.items[itemId]?.toxic);
    const maxStock = station?.maxStock ?? spec.initialStock ?? 6;
    const currentStock = station?.stock ?? maxStock;

    const matchingRecs = Object.values(discipline.recipes).filter((r) => r.inputs.includes(itemId));
    const usedInRecipes = matchingRecs.map((r) => ({
      inputNames: r.inputs.map(itemName),
      outputName: itemName(r.output),
      how: r.how,
      why: r.why,
    }));
    const ioFlows: InstrumentManualIoFlow[] = matchingRecs.slice(0, 2).map((r) => ({
      inputs: r.inputs.map((id) => ({
        id,
        name: itemName(id),
        toxic: Boolean(discipline.items[id]?.toxic),
      })),
      output: { id: r.output, name: itemName(r.output) },
    }));

    const reagentHazards = discipline.hazards
      .filter((h) => h.trigger.kind === "wrong_input" && h.trigger.item === itemId)
      .map((h) => ({
        name: h.name,
        warning: `${h.description}（原理：${h.scienceNote}）`,
      }));

    const warnings: InstrumentManualWarning[] = [];
    if (isToxic) {
      warnings.push({ kind: "toxic", text: "残液与久持会中毒扣血" });
    }
    if (reagentHazards.length > 0) {
      warnings.push({ kind: "fire", text: "严禁错投至非匹配仪器" });
    }

    return {
      id: `station:${spec.id}`,
      stationId: spec.id,
      title: `${spec.label} · 试剂台`,
      subtitle: `${discipline.name} · 限量配给试剂耗材台`,
      category: "试剂耗材台",
      brief: isToxic ? "限量有毒试剂，久持或残液会中毒" : "限量配给试剂，支持多取退库与补领",
      accentColor: spec.tint ?? discipline.accentColor,
      actionBadge: { key: "E / R", text: "取用退库 · 耗尽补领" },
      ioFlows: ioFlows.length > 0 ? ioFlows : undefined,
      warnings: warnings.length > 0 ? warnings : undefined,
      stockInfo: { stock: currentStock, maxStock },
      summary: `定量储存「${reagentName}」的标准试剂配给位（满额 ${maxStock} 瓶）。每次取用真实扣减库存，支持原位退库与耗尽补领。`,
      steps: [
        `倾倒取用：空手靠近并按 E 或左键，从母瓶定量倾倒取走 1 瓶「${reagentName}」（当前余量 ${currentStock}/${maxStock}）。`,
        "多取退回：若误取或暂不需要，手持同一试剂回到本试剂台按 E 即可原样放回退库（库存 +1）。",
        "精准暂放：按 G 键可将试剂瓶精准轻放于准星瞄准的实验台面或地面（按 R 旋转角度），随时可走近拾取复用。",
        "耗尽补领：库存清零后可优先拾取场内散落试剂瓶，或靠近按 R / 点击「补领试剂」补充至满额。",
      ],
      recipes: usedInRecipes.length > 0 ? usedInRecipes : undefined,
      hazards: reagentHazards.length > 0 ? reagentHazards : undefined,
      tips: [
        "初始 6 瓶配额已足够无损耗完成本实验舱全部 5 项精密实验并留有余量。",
        "切勿在带液状态下盲目乱摔，碎瓶不仅浪费库存，还会留下湿滑残液并抬升安全警戒星级。",
      ],
    };
  }

  if (spec.kind === "deliver") {
    return {
      id: `station:${spec.id}`,
      stationId: spec.id,
      title: spec.label,
      subtitle: "Automated Robotic Sample Intake · 合成成品交付站",
      category: "中控与物流设施",
      brief: "机械臂扫码验收入库，登记结题进度",
      accentColor: spec.tint ?? discipline.accentColor,
      actionBadge: { key: "E / F", text: "交付成品 / 凌空投递" },
      summary:
        "配备协作机械臂与扫码检测单元的合成成品接收台，自动校验交付样品是否匹配当前实验清单并登记结题进度。",
      steps: [
        "携带本实验舱对应的合成成品样品靠近交付台，按 E 或点击即可由机械臂扫描入库。",
        "熟练后可从远距离瞄准交付台按 F 凌空投递，精准入台还可获得额外凌空投递加分。",
        "分析表征类任务（如超导悬浮、凝胶成像、红外/核磁/气相）直接在仪器上按 E 签发报告，无需送到此处。",
      ],
      tips: [
        "部分中间产物（如萃取液、陶瓷坯、菌体沉淀、色谱纯馏分）既可直接入库，也可继续加工为高阶成品。",
      ],
    };
  }

  if (spec.kind === "bin") {
    return {
      id: `station:${spec.id}`,
      stationId: spec.id,
      title: spec.label,
      subtitle: "Hazardous Waste Disposal Bin · 规范危废收集站",
      category: "安全设施",
      brief: "密封危废收集桶，安全弃置多余样品",
      accentColor: spec.tint ?? "#c4453c",
      actionBadge: { key: "E", text: "弃置手中样品" },
      warnings: [{ kind: "warn", text: "灭火器与黄沙不可丢入" }],
      summary:
        "耐腐蚀密封型实验室危险废物回收桶，用于安全处置多余反应液、污染耗材与报废中间产物，避免随意倾倒造成地面污染。",
      steps: [
        "手持不需要的试剂或样品靠近危废桶，按 E 或左键即可安全投入回收。",
        "若只是暂时腾手，优先考虑放回原试剂台（退还库存）或按 G 轻放于台面，避免浪费有限试剂。",
        "CO₂ 灭火器与消防黄沙不可投入危废桶，使用完毕请放回专用安全器材位。",
      ],
      tips: ["空手靠近地面化学残液按 E 可用吸附棉擦净，防止冲刺时打滑摔倒。"],
    };
  }

  if (spec.kind === "tray") {
    const isRobotHub = spec.label.includes("机械臂") || discipline.id === "robot";
    const isPassBox = spec.label.includes("传递");
    return {
      id: `station:${spec.id}`,
      stationId: spec.id,
      title: spec.label,
      subtitle: isRobotHub
        ? "Robotic Hub Transfer Pad · 中央协作机械臂中转台"
        : isPassBox
          ? "Interlocked Pass-Through Window · 跨室隔离传递台"
          : "Lab Staging Bench · 样品暂存与交接台",
      category: isRobotHub ? "中控与物流设施" : "公共实验设施",
      brief: isRobotHub
        ? "机械臂自动识别并转运台上样品"
        : isPassBox
          ? "跨室隔离传递缓冲，缩短往返动线"
          : "临时暂存或交换单件器皿的缓冲台",
      accentColor: spec.tint ?? "#2e7b8a",
      actionBadge: { key: "E / F", text: "暂存交换 / 抛投上台" },
      summary: isRobotHub
        ? "位于分析长廊中枢的自动化调度托盘，中央协作机械臂会自动识别台上样品并智能转运至对应空闲分析仪器或成品交付台。"
        : isPassBox
          ? "配合跨室隔离传递窗使用的专用物料交接与冷却台，单人可大幅缩短跨室动线，双人协作时可高效交接样品与试剂。"
          : "专用于临时周转、暂存或双人交接单一器皿的缓冲工位，可在突发火情或流程衔接时快速腾出双手。",
      steps: [
        "手持物品靠近按 E 可将样品放上台面；若台上已有物品则会与手中物品一键交换。",
        "空手靠近按 E 即可取走台上暂存的器皿；也可按 F 远程抛投稳稳落台。",
        ...(isRobotHub
          ? ["放下原料或纯馏分后稍候片刻，中央机械臂会自动抓取并精准送达目标工位，且附带协同加分。"]
          : []),
      ],
      tips: ["除专用暂存台外，也可在任意实验台面用准星瞄准后按 G 精准摆放物品。"],
    };
  }

  if (spec.kind === "extinguisher") {
    const maxStock = station?.maxStock ?? spec.initialStock ?? 1;
    const currentStock = station?.stock ?? maxStock;
    return {
      id: `station:${spec.id}`,
      stationId: spec.id,
      title: spec.label,
      subtitle: "Pressurized CO₂ Fire Extinguisher Cabinet · 精密仪器灭火专柜",
      category: "安全设施",
      brief: "全舱仅配 1 支，无残留扑灭仪器火情",
      accentColor: spec.tint ?? "#c4382f",
      actionBadge: { key: "E取放 · 左键/Q喷", text: "取放归位 / 喷射灭火" },
      stockInfo: { stock: currentStock, maxStock },
      warnings: [
        { kind: "warn", text: "金属火无效 · 禁带入核磁室" },
        { kind: "warn", text: "无火乱喷会抬升警戒星级" },
      ],
      summary:
        "洁净无残留型二氧化碳灭火器（全舱限量 1 支），通过释放低温 CO₂ 气雾窒息隔氧，专用于扑救精密仪器电路与有机溶剂火情。注意：对活泼金属火无效，且严禁带入强磁核磁室！",
      steps: [
        "火情发生时先空手（或按 G 放下手中样品），靠近灭火器柜按 E 取下 CO₂ 灭火器。",
        "奔赴起火仪器旁按左键或 Q 喷射干冰白雾扑灭火势；若遇金属火请改取消防砂桶黄沙。",
        "火势扑灭后请将灭火器带回原柜按 E 归位；若随手遗落场内，空柜不会刷出新灭火器。",
      ],
      hazards: [
        {
          name: "无火乱喷、金属火失效与强磁吸附",
          warning:
            "向无火区域乱喷高压 CO₂ 或乱甩钢瓶会抬升安全警戒星级；对活泼金属火无效；带入核磁强磁室会被磁体猛烈吸飞！",
        },
      ],
      tips: ["灭火器同样支持按 G 精准轻放在任意台面或地面，方便随时就近取用。"],
    };
  }

  // breaker
  return {
    id: `station:${spec.id}`,
    stationId: spec.id,
    title: spec.label,
    subtitle: "Master Power Breaker Console · 全舱主控配电闸台",
    category: "中控与物流设施",
    brief: "主控配电闸，过载复位触发1.5×超频",
    accentColor: spec.tint ?? "#f59e0b",
    actionBadge: { key: "E", text: "过载时一键复位超频" },
    warnings: [{ kind: "fire", text: "禁砸器皿（短路跳闸）" }],
    summary:
      "控制整座分析中枢供电回路的主控断路器与稳压单元。发生周期性电网过载时，可一键合闸复位并激活短时全舱超频加速。",
    steps: [
      "电网正常时保持稳态供电，无需操作。",
      "当顶部出现「电网过载」警报且全舱仪器降速 50% 时，迅速靠近电闸台按 E 一键复位。",
      "复位成功后将获得抢修加分，并触发 8 秒全舱 1.5× 仪器超频运转！",
    ],
    hazards: [
      {
        name: "严禁向电闸台抛掷液体或器皿",
        warning: "向高压主控电闸砸入试剂瓶会直接引发全舱短路爆弧跳闸与高等级安全警戒！",
      },
    ],
    tips: ["提前规划过载抢修路线，利用 1.5× 超频窗口可同时推进核磁与气相双线分析任务。"],
  };
}

export function getPropManual(manualId: string, fallbackLabel?: string): InstrumentManual {
  const existing = PROP_MANUALS[manualId];
  if (existing) {
    return existing;
  }
  const title = fallbackLabel?.trim() || "实验室标准设施";
  return {
    id: `prop:${manualId}`,
    title,
    subtitle: "Standard Laboratory Facility · 实验舱配套设施",
    category: "公共实验设施",
    brief: "实验室标准安全与辅助配套设施",
    accentColor: "#64748b",
    actionBadge: { key: "按 I", text: "查阅设施速查卡" },
    summary: `${title}是实验室标准安全与辅助配套设施，维持实验舱日常规范运行与环境洁净。`,
    steps: [
      "实验操作前后请保持设施表面整洁，避免在周边通道堆放易碎器皿。",
      "如遇紧急异常或火情，请优先使用对应灭火器材与门口洗眼水槽处置。",
    ],
    tips: ["可随时点击其他精密仪器或按 I 键查阅对应标准操作规程（SOP）。"],
  };
}
