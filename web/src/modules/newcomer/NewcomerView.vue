<script setup>
/**
 * 新人专区：给“想参加但什么都不知道”的同学一条完整路线。
 *
 * 和 /guide 的分工：
 *  - /guide 解决“立项书怎么写、选题怎么定”，偏队长和已组队的人；
 *  - /newcomer 解决“三下乡到底是什么、我下一步找谁、要花多少钱、怎么去”，
 *    偏第一次参加、连报名入口都找不到的人。
 *
 * 所有政策口径都写成“以学校/学院当年最新通知为准”，不冒充官方文件。
 */
import { ref, computed, onMounted } from 'vue'
import {
  Compass, Users, Route, Wallet, ClipboardList, MapPin, Bus, Pill,
  ShieldCheck, FileCheck2, Phone, Check, ChevronDown, AlertTriangle,
  ArrowRight, Printer, Copy, CheckCheck, HeartHandshake, School,
  Building2, Backpack, Sun, CloudRain, Home, UserCheck, ListChecks,
  BookOpen, Info, CalendarDays, HandCoins, Landmark, Stethoscope,
  Utensils, Bug, Thermometer, MessageCircle, Rocket
} from 'lucide-vue-next'

const SECTIONS = [
  { id: 'understand', label: '先搞懂' },
  { id: 'start', label: '刚知道' },
  { id: 'ask', label: '问团委' },
  { id: 'process', label: '全流程' },
  { id: 'money', label: '费用' },
  { id: 'roles', label: '分工' },
  { id: 'contact', label: '对接当地' },
  { id: 'travel', label: '怎么去' },
  { id: 'health', label: '药箱健康' },
  { id: 'safety', label: '安全底线' },
  { id: 'pack', label: '出发清单' },
  { id: 'faq', label: '常见问题' }
]

const FACTS = [
  { icon: Compass, title: '是什么', desc: '大学生暑期社会实践，常见支教、调研、助农、普法、健康服务、文化记录等。不是旅游，也不是平台组织的活动。' },
  { icon: School, title: '谁组织', desc: '学校团委、学院团委发通知、立项、审批；指导老师带队或指导。本平台只做交流，不组织、不报名、不收费。' },
  { icon: CalendarDays, title: '什么时候', desc: '多数学校 3–6 月宣传、组队、立项，7–8 月下乡，9 月结项。各校时间不同，以今年通知为准。' },
  { icon: MapPin, title: '去哪', desc: '学校或学院统一联系的实践地，或队伍自行对接的县、乡、村、学校、合作社。无论哪种，都要有接收单位。' },
  { icon: Wallet, title: '花多少钱', desc: '可能由学校/学院补贴、报销或包干，也可能完全自费。先问清经费类型和报销范围，再决定去多远、去几天。' },
  { icon: HeartHandshake, title: '能带走什么', desc: '有的学校/学院给社会实践学分或学时，有的只给证明、评优或经历，有的不认定学分；不要默认一定有。报名前问清学院团委和教务。' }
]

const FORMS = [
  {
    tag: '形式一',
    title: '学院 / 老师牵头组队',
    who: '适合第一次参加、想跟着成熟队伍走的同学',
    steps: [
      '学院发布通知，老师定选题、地点或实践方向',
      '学生报名，学院/老师筛选组队',
      '老师带队下乡，或远程指导、由队内高年级学生带队',
      '团队按学院统一安排完成立项、保险、报备和结项'
    ],
    note: '你要做的：盯紧学院通知，按要求报名，主动认领一项具体工作。不要只问“带不带我”，要让老师看到你能干什么。'
  },
  {
    tag: '形式二',
    title: '学生自由组队',
    who: '适合有明确选题、本地资源或老队员带新人的情况',
    steps: [
      '先找学院团委确认：今年允不允许自由组队、有什么条件',
      '自己凑齐队伍，找指导教师，确定选题和实践地',
      '联系接收单位，写申报书，参加学院立项答辩',
      '通过后买保险、报备、下乡，最后结项'
    ],
    note: '你要做的：不要先买票、先建群、先收钱。先确认学院政策，再动。自由组队不等于“没人管”，安全责任和材料一样不少。'
  }
]

const ASK_QUESTIONS = [
  '今年学院是老师牵头组队，还是学生自由组队？两种都允许吗？',
  '报名和立项的截止时间是什么时候？答辩大概安排在几月？',
  '队伍人数、年级和专业有限制吗？允许跨学院、跨专业组队吗？',
  '必须配指导教师吗？老师是带队下乡，还是远程指导？',
  '实践地是学校统一安排，还是可以自己联系？接收证明有没有固定模板？',
  '经费是学校/学院补贴、实报实销，还是完全自费？报销范围、上限、发票抬头和截止时间是什么？',
  '保险由谁买？保额多少、保哪些内容、什么时候生效？',
  '学院今年认不认学分/学时？如果认，怎么认定、什么时候公示；如果不认，有没有实践证明或评优？结项要交哪些材料？',
  '暑期安全报备、每日打卡、紧急联系人、家长知情书有什么要求？',
  '有没有官方通知群、文件下载链接和负责老师的联系方式？'
]

const copied = ref(false)
const copyFailed = ref(false)
function copyQuestions() {
  const text = '第一次参加三下乡，想向您确认这些事：\n' +
    ASK_QUESTIONS.map((q, i) => `${i + 1}. ${q}`).join('\n') +
    '\n\n我是XX学院XX专业XX级的学生XXX，想把今年政策和流程问清楚，麻烦老师指点。'
  // 先走同步 execCommand：它必须在用户点击的同一个调用栈里，最稳。
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.top = '-9999px'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch { ok = false }
  document.body.removeChild(ta)
  if (ok) {
    copied.value = true
    copyFailed.value = false
    setTimeout(() => { copied.value = false }, 1800)
    return
  }
  // 老浏览器/权限受限时再试异步剪贴板；失败也给明确反馈，不假装成功。
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      copied.value = true
      copyFailed.value = false
      setTimeout(() => { copied.value = false }, 1800)
    }).catch(() => {
      copyFailed.value = true
      setTimeout(() => { copyFailed.value = false }, 2200)
    })
    return
  }
  copyFailed.value = true
  setTimeout(() => { copyFailed.value = false }, 2200)
}

const STEPS = [
  {
    month: '3–4 月',
    title: '先看通知，别先焦虑',
    lead: '这一阶段只做一件事：把今年政策问清楚。',
    todo: [
      '关注校团委、学院公众号、年级群和辅导员通知',
      '找学院团委老师/辅导员问：今年形式、时间、名额、材料',
      '翻一遍往届通知和优秀团队材料，知道“立项”长什么样'
    ],
    output: '一份今年通知 + 一张截止时间表',
    pitfall: '只问“我能参加吗”，不问“今年怎么参加”，很容易错过报名。'
  },
  {
    month: '4–5 月',
    title: '组队、找指导老师、定选题',
    lead: '队伍不是越多人越好，是每件事都有人干。',
    todo: [
      '先确认学院允许的组队方式，再拉人',
      '找一位愿意签字、愿意接电话的指导教师',
      '把选题缩到“一个村、一个群体、一个具体问题”',
      '明确队长、安全员、财务、宣传等角色'
    ],
    output: '队伍名单 + 指导教师 + 一句话选题',
    pitfall: '先定“去哪个村”再倒推做什么，申报书会写得很空。'
  },
  {
    month: '5–6 月',
    title: '对接实践地，拿到接收证明',
    lead: '这一步决定你们到了地方有没有人接、有没有地方住。',
    todo: [
      '通过学院团委开介绍信/联系函',
      '联系目的地县/区团委、乡镇团委、村两委或学校',
      '确认接收意愿、住宿、场地、活动对象和到达时间',
      '拿到盖章的接收证明，保存联系人姓名、职务、电话'
    ],
    output: '接收证明 + 联系人清单 + 乘车/住宿方案',
    pitfall: '只在微信上说“好的”不算确认。出发前三天必须再打一次电话。'
  },
  {
    month: '6–7 月',
    title: '立项、答辩、报备、买保险',
    lead: '学校认不认这支队伍，就看这一轮材料。',
    todo: [
      '按学院模板写申报书：问题、地点、日程、分工、成果、预算、安全预案',
      '参加立项答辩，准备 3 分钟和 1 分钟两个版本',
      '按学校要求在三下乡系统/中青校园完成报备',
      '确认保险已生效，做一次安全培训'
    ],
    output: '立项通过 + 报备截图 + 保险单 + 安全预案',
    pitfall: '报备逾期、保险没生效，等于没立项。每年都有人栽在这两件事上。'
  },
  {
    month: '7–8 月',
    title: '下乡执行：每天报平安、当天整理',
    lead: '实践期的素材质量，决定 9 月能不能交出东西。',
    todo: [
      '到当地先到团委/村委报到，确认住宿和应急通道',
      '每天早晚点名，向指导老师/学院报平安',
      '当天照片当天导、当天命名，访谈当天记三行',
      '遇到突发情况先停活动，再报告，不硬撑'
    ],
    output: '实践日志 + 照片原图 + 访谈记录 + 签到表',
    pitfall: '只拍照不记录，最后写报告全是形容词，一条数据都拿不出来。'
  },
  {
    month: '8–9 月',
    title: '结项：把做过的事变成材料',
    lead: '同一批材料可以同时用于结项、评优和后续比赛。',
    todo: [
      '写调研报告/总结报告：有数据、有访谈原话、有具体建议',
      '整理照片原图、推文、媒体报道、签到表和发票',
      '按学院清单逐项核对，别漏盖章和签字',
      '向接收单位回赠一份能用的成果'
    ],
    output: '结项材料包（报告 + 照片 + 宣传 + 票据）',
    pitfall: '照片被微信压缩到几百 K，是最常见的退回原因。用原图。'
  },
  {
    month: '9–10 月',
    title: '报销、学分/学时（如学院有）、成果转化',
    lead: '别交完材料就解散群，后面还有手续。',
    todo: [
      '按学校财务要求整理发票、行程单、住宿清单',
      '确认学院是否认定学分/学时；如果有认定，关注名单和公示时间',
      '把报告改造成挑战杯、大创、社会实践论文等成果',
      '给下一届留一份“避坑版”经验'
    ],
    output: '报销到账（如有）+ 学分/学时认定（如学院有）+ 可复用成果',
    pitfall: '发票抬头开错、票据丢失，往往只能自己承担。'
  }
]

const FUNDING = [
  {
    title: '学校 / 学院报销',
    tag: '较常见',
    desc: '先垫付、后报销，或按额度实报实销。重点问清：哪些能报、上限多少、发票抬头、截止时间、要不要行程单。',
    good: '保留每一张车票、住宿发票和支付记录，拍照备份。'
  },
  {
    title: '包干 / 定额补贴',
    tag: '看学校',
    desc: '按队或按人给一笔钱，超支自理。重点问清：发放时间、是否要先垫付、剩余要不要退回。',
    good: '出发前做预算，公共账本每天记，别一个人垫全队。'
  },
  {
    title: '无补贴 / 完全自费',
    tag: '很常见',
    desc: '学校不补贴时，费用由队员分摊。近处、短队、学校统一安排的队伍，通常压力更小。',
    good: '先开家庭会议和队内预算会，确定每人预交金额和多退少补规则。'
  }
]

const budget = ref({
  transport: '',
  localTransport: '',
  lodging: '',
  food: '',
  insurance: '',
  materials: '',
  other: '',
  emergency: ''
})
const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : 0
}
const hasAnyCost = computed(() =>
  ['transport', 'localTransport', 'lodging', 'food', 'insurance', 'materials', 'other', 'emergency']
    .some((k) => num(budget.value[k]) > 0)
)
const totalBudget = computed(() =>
  num(budget.value.transport) +
  num(budget.value.localTransport) +
  num(budget.value.lodging) +
  num(budget.value.food) +
  num(budget.value.insurance) +
  num(budget.value.materials) +
  num(budget.value.other) +
  num(budget.value.emergency)
)
const money = (n) => '¥' + Math.round(num(n)).toLocaleString('zh-CN')

const MONEY_RULES = [
  '出发前把预算发到队群和家长群，写清每人预交多少、谁管钱、怎么退。',
  '公共账本每天记，票据当天拍照，纸质票放固定文件袋。',
  '队长不要既管决策又管钱，财务至少两人互核。',
  '不要虚开发票、不要虚报人数、不要把补贴当成收入。',
  '不要向村民收费，也不要承诺“给钱、给项目、给名额”。',
  '学校不补贴时，可以问学院有没有实践专项、企业赞助或公益基金；所有赞助走学院审批，不私自拉赞助。',
  '预算紧张时，可以优先考虑近处、短队或学校统一安排的队伍；不建议借钱硬撑，具体由你们和家里商量。'
]

const ROLES = [
  { role: '队长', duty: '总协调、对接团委和老师、定日程、做最终决定', backup: '副队长', proof: '立项/报备截图、会议记录' },
  { role: '安全员', duty: '安全预案、每天点名、天气和路况、就医和紧急联络', backup: '队长', proof: '每日报平安记录、应急联络表' },
  { role: '财务 / 后勤', duty: '预算、记账、票据、交通住宿、物资采购', backup: '队长', proof: '账本、发票、物资清单' },
  { role: '外联', duty: '介绍信、接收证明、县乡团委/村委/学校对接', backup: '队长或指导老师', proof: '接收证明、联系人清单' },
  { role: '调研 / 教学', duty: '问卷、访谈、课程设计、教案、活动执行', backup: '全体队员', proof: '问卷、访谈记录、教案、签到表' },
  { role: '宣传', duty: '拍照、视频、推文、日报、素材归档', backup: '全体队员', proof: '照片原图、推文链接、素材目录' },
  { role: '资料员', duty: '会议记录、申报材料、结项报告统稿', backup: '队长', proof: '材料清单、报告终稿' }
]

const CONTACT_CHAIN = [
  { step: '01', title: '学院团委', who: '团委书记 / 实践部负责老师 / 辅导员', why: '确认政策、立项、介绍信、保险、报备' },
  { step: '02', title: '目的地县 / 区团委', who: '学校部、青年发展部或办公室', why: '对接乡镇、学校，确认接收函和活动范围' },
  { step: '03', title: '乡镇团委', who: '乡镇团委书记 / 副书记', why: '落到具体村、场地、住宿和安全联系人' },
  { step: '04', title: '村两委 / 村小 / 合作社', who: '村支书、村主任、校长、合作社负责人', why: '确定活动对象、场地、入户名单和实际需求' },
  { step: '05', title: '到当地报到', who: '村委 / 学校 / 乡镇团委', why: '亮明身份、递交介绍信、确认日程和紧急联系人' }
]

const CONTACT_TIPS = [
  '先发正式函件或介绍信照片，再打电话确认；不要只发一条微信等回复。',
  '提前 2–4 周对接，出发前 3 天再确认一次到达时间、人数和住宿。',
  '自报家门说清楚：学校、学院、团队、人数、时间、活动内容、需要对方支持什么。',
  '不要越过学院团委直接找村；如果已有熟人关系，也要让学院团委知情。',
  '不要承诺给钱、给项目、给政策、给名额；不要替当地做决定。',
  '拍照、录音、直播先征得同意；未成年人正脸和村民隐私要打码。'
]

const CONTACT_SCRIPT = '老师您好，我是XX大学XX学院XX实践队队长XXX。我们计划X月X日到X月X日，在XX村开展XX活动，共X人，指导教师是XXX，学院团委已立项/我们正在走立项流程。想跟您确认：接收证明怎么开、村里能否提供住宿或场地、哪天方便报到、需要我们提前发什么材料。我的电话是XXX，随时可以联系。'

const TRAVEL = [
  { icon: Bus, title: '高铁 / 火车', desc: '提前买票，学生票按要求做资质核验；保留车票和行程单。夜间到站要提前安排接站，不要让队员独自打车。' },
  { icon: Bus, title: '长途汽车', desc: '到正规客运站坐车，问清末班车和是否到村口；全程系安全带；容易晕车的提前吃药。' },
  { icon: Bus, title: '包车', desc: '只找有营运资质的正规公司，签合同、验驾驶证和保险；不坐黑车、不坐超载车；车牌和司机电话发到队群。' },
  { icon: Home, title: '自驾', desc: '不疲劳驾驶、不酒驾；山区、雨天、夜间减速；全员系安全带；提前检查车况和保险，备好拖车电话。' }
]

const TRAVEL_NOTES = [
  '队长按最终确认的名单买票；学院统一购票就按老师通知，不要自己重复买，也不要把还没确认的人先垫上。',
  '县城到乡镇、乡镇到村，往往是最容易出问题的一段：提前问班次、末班时间、能否到村口。',
  '住宿订好后，出发前 3 天再确认房态、最晚到店时间、定金/尾款和退改规则；不要只留一张平台订单截图。',
  '不要夜间赶山路。天气不好就改住县城，第二天再进村，不差这半天。',
  '到村第一件事：报到、报平安、看住宿和逃生通道、确认最近卫生院/派出所/超市。',
  '行李里放一份纸质应急联络表，手机存离线地图和当地联系人电话。'
]

const MED_KIT = [
  { icon: Thermometer, title: '感冒退烧', items: '对乙酰氨基酚或布洛芬、体温计、口罩', note: '不要和含同成分的复方感冒药重复吃。' },
  { icon: Utensils, title: '肠胃', items: '蒙脱石散、口服补液盐、益生菌、健胃消食片', note: '腹泻最怕脱水，口服补液盐比只喝白水有用。' },
  { icon: Bug, title: '过敏 / 蚊虫', items: '氯雷他定或西替利嗪、炉甘石洗剂、驱蚊液、止痒膏', note: '有过敏史的人先问医生，别第一次在村里试新药。' },
  { icon: Bus, title: '晕车', items: '茶苯海明、晕车贴、塑料袋、纸巾', note: '按说明书提前用；吃完容易困，别让吃药的人开车。' },
  { icon: Stethoscope, title: '外伤', items: '碘伏棉签、创可贴、无菌纱布、弹性绷带、医用胶带、小剪刀、镊子、一次性手套', note: '伤口先用流动水冲，再消毒；大出血直接按压并就医。' },
  { icon: Sun, title: '防暑', items: '藿香正气（注意剂型）、口服补液盐、清凉油、冰袋、遮阳帽', note: '中暑昏迷、体温很高、抽搐，立即打 120，不要只灌水。' },
  { icon: Pill, title: '个人处方药', items: '自己常用的药、处方/病历照片、过敏信息', note: '带够全程用量，保留包装；告诉队长和安全员放在哪。' }
]

const MED_RED_FLAGS = [
  '高热不退、意识模糊、抽搐、呼吸困难、胸痛、剧烈腹痛',
  '持续呕吐/腹泻、明显脱水、尿量很少、站起来头晕',
  '严重过敏：全身荨麻疹、嘴唇/喉咙发紧、呼吸困难',
  '外伤大出血、骨折、头部受伤后呕吐或昏迷',
  '蛇咬伤、中暑昏迷、食物中毒群体发病'
]

const SAFETY = [
  '不私自下水、不在河湖水库野泳，不让学生在无防护水边玩耍。',
  '不夜间单独外出，不单独行动；出门至少两人同行，告知队长去向。',
  '不坐黑车、无牌车、超载车、农用车；包车必须验资质和保险。',
  '不饮酒、不赌博、不参与当地纠纷；遇到冲突先撤离再报告。',
  '不进危房、废弃矿洞、施工工地、高压线附近；不冒险攀爬。',
  '不擅自飞无人机、不拍摄敏感区域、不直播未征得同意的村民。',
  '不向村民承诺钱、项目、政策、名额；不替当地做决定。',
  '涉及未成年人的活动，要有家长知情同意和老师在场。',
  '每天报平安、打卡、发定位；队长要知道每个人在哪。',
  '遇事第一时间报警/120，并联系指导老师和学院团委，不隐瞒、不私了。'
]

const PACKING = [
  { id: 'docs', title: '证件与手续', items: ['身份证、学生证', '介绍信、接收证明', '立项/报备截图', '保险单', '家长知情书/健康信息表'] },
  { id: 'travel', title: '交通与住宿', items: ['车票、行程单', '住宿地址和联系人', '住宿订单、定金凭证、退改规则', '离线地图', '充电宝、充电线', '手电筒、雨具', '少量现金'] },
  { id: 'clothes', title: '衣物', items: ['长袖长裤（防蚊防晒）', '运动鞋、拖鞋', '换洗衣物、外套', '帽子、防晒霜', '晾衣绳/衣架'] },
  { id: 'med', title: '药箱', items: ['感冒退烧药', '肠胃药、口服补液盐', '抗过敏药、驱蚊液', '晕车药', '外伤包（碘伏/纱布/创可贴）', '个人处方药'] },
  { id: 'work', title: '教学与调研', items: ['教案/课程表', '问卷、访谈提纲', '签到表、反馈表', '队旗、横幅', '文具、教具', '相机、存储卡'] },
  { id: 'money', title: '财务与宣传', items: ['预算表、账本', '票据袋、发票抬头', '备用金', '素材命名规则', '推文模板', '移动硬盘/网盘'] }
]

const FAQ = [
  { q: '我大一，谁也不认识，能参加吗？', a: '能，但先从学院团委入手。老师牵头的队伍通常更适合第一次参加，但也要看学院今年安排和你想做什么；报名后主动认领一项具体工作，比如拍照、记账、写推文。平台组队大厅可以看，但平台不是报名入口。' },
  { q: '我刚知道要组队，学院还要选拔，现在来得及吗？', a: '先看今年通知的截止时间，别先假设来不及。学院先选人的，马上报名并准备 1 分钟自我介绍；自由组队的，先确认政策、找指导老师和缺的角色。已经截止就问补报、机动队员、其他队缺不缺人。不要付费买名额，也不要在结果出来前先买票、交大额费用。' },
  { q: '平台能帮我报名或立项吗？', a: '不能。本平台只用于交流、经验分享和资料参考，不组织三下乡，也不代办报名、立项、保险和评优。报名和立项找学院团委。' },
  { q: '学校不补贴，我还去吗？', a: '没有统一答案，也不该由平台替你们决定。把交通、住宿（按间/晚）、吃饭（食堂/外卖/自己做/搭伙）、保险、药品算清楚，和家里、队友商量；预算紧张可以选近处、短队或学校统一安排的队伍，或等下一次。不建议借钱硬撑。' },
  { q: '可以跨学院、跨专业组队吗？', a: '很多学校允许，但各校规定不同。跨学院可能涉及立项归属、保险、学分认定和安全责任，先问清楚两个学院的团委。' },
  { q: '一定要有指导老师吗？', a: '多数学校要求，且需要老师签字、参加答辩或带队。具体以今年通知为准，不要先斩后奏。' },
  { q: '实践地必须学校安排吗？', a: '不一定。有的学校统一安排，有的允许自行联系。自行联系要先经学院团委同意，拿到接收证明，再买票。' },
  { q: '家长担心安全怎么办？', a: '把学校通知、行程、住宿地址、保险单、指导老师和队长电话给家长；每天报平安；不隐瞒风险。家长不同意时，不要硬来。' },
  { q: '保险怎么买？', a: '问学院团委是统一买还是自行买。一般要覆盖往返和整个实践期的意外伤害、意外医疗；确认保额、生效时间和理赔电话。' },
  { q: '到了村里没人理怎么办？', a: '先联系村委/乡镇团委，说明介绍信和对接人；不要硬闯、不要和村民争执。若确实无法对接，联系学院团委调整计划或撤回。' },
  { q: '想评优、拿学分，要提前做什么？', a: '先问学院今年认不认学分/学时，有的学院给、有的不给；不管认不认，立项、报备、保险、结项材料都尽量做全。平时留照片原图、访谈记录、签到表和发票。评优和学分认定标准以学校、学院文件为准。' }
]

const openFaq = ref(0)

const LS_PACK = 'newcomer:packing'
const checked = ref({})
onMounted(() => {
  try { checked.value = JSON.parse(localStorage.getItem(LS_PACK) || '{}') || {} } catch { checked.value = {} }
})
const packingTotal = PACKING.reduce((sum, g) => sum + g.items.length, 0)
const packingDone = computed(() => Object.values(checked.value).filter(Boolean).length)
function togglePack(key) {
  checked.value = { ...checked.value, [key]: !checked.value[key] }
  try { localStorage.setItem(LS_PACK, JSON.stringify(checked.value)) } catch { /* 忽略 */ }
}

function printPage() {
  window.print()
}
</script>

<template>
  <div class="container page wide newcomer">
    <header class="hero">
      <div class="hero-top">
        <span class="hero-badge">新人专区</span>
        <span class="hero-kicker">第一次参加三下乡 · 从这一页开始</span>
      </div>
      <h1 class="hero-title">先搞懂，再出发</h1>
      <p class="hero-sub">
        报名找谁、流程怎么走、学校不补贴要花多少钱、队伍怎么分工、到了当地找谁、
        住哪、坐什么车、带什么药——这一页尽量一次讲清楚。
      </p>
      <div class="hero-actions">
        <a href="#start" class="btn-primary"><Rocket :size="15" />刚知道要组队 / 选拔？先看这里</a>
        <a href="#ask" class="btn-ghost">要问团委的 10 件事</a>
        <button type="button" class="btn-ghost" @click="printPage">
          <Printer :size="15" />打印这一页
        </button>
      </div>
      <p class="hero-note">
        <Info :size="15" />
        <span>
          本页是往届经验整理，<b>不是学校通知，也不是报名入口</b>。三下乡由学校/学院团委组织，
          今年具体形式、时间、名额、经费、保险和学分认定，<b>以你们学校及学院最新通知为准</b>。
        </span>
      </p>
      <p class="tip hero-tip">
        <Info :size="15" />
        学院统一安排交通、住宿、实践地或吃饭时，这些由老师对接，队员按通知交信息、买票或等统一购票即可；本页的预算和订房部分可以跳过。
      </p>
    </header>

    <!-- 页内导航 -->
    <nav class="toc" aria-label="新人专区页内导航">
      <a v-for="s in SECTIONS" :key="s.id" :href="'#' + s.id">{{ s.label }}</a>
    </nav>

    <!-- 先搞懂 -->
    <section id="understand" class="block">
      <div class="block-head">
        <h2><Compass :size="19" />一分钟看懂：三下乡到底是什么</h2>
        <p>先把最常见的六个问题说清楚，后面的流程才不会慌。</p>
      </div>
      <div class="fact-grid">
        <div v-for="f in FACTS" :key="f.title" class="fact">
          <span class="fact-icon"><component :is="f.icon" :size="18" /></span>
          <b>{{ f.title }}</b>
          <p>{{ f.desc }}</p>
        </div>
      </div>

      <h3 class="sub-title"><Users :size="17" />参加形式：先问清楚你们学院是哪一种</h3>
      <div class="forms">
        <article v-for="f in FORMS" :key="f.title" class="form-card">
          <div class="form-top">
            <span class="form-tag">{{ f.tag }}</span>
            <span class="form-who">{{ f.who }}</span>
          </div>
          <h4>{{ f.title }}</h4>
          <ol>
            <li v-for="(s, i) in f.steps" :key="i">{{ s }}</li>
          </ol>
          <p class="form-note">{{ f.note }}</p>
        </article>
      </div>
      <p class="inline-warn">
        <AlertTriangle :size="15" />
        有的学院是老师建队带着去，有的学院允许学生自由组队。两种都可能，但都必须经过学院团委立项/备案、买保险、做安全报备。
        <b>不要相信“付费代报名”“付费保立项”</b>，学校立项不收费。
      </p>
      <p class="tip">
        <Info :size="15" />
        “返家乡”一般是个人实践，和团队“三下乡”不是同一套报名与认定，别混着报；具体以学校通知为准。
      </p>
      <p class="inline-warn">
        <AlertTriangle :size="15" />
        <b>不要默认参加就有学分/学时。</b>
        有的学校/学院给，有的只给证明、评优或经历，有的不认定；例如有同学反馈，内蒙古科技大学自动化与电气工程学院（自电学院）往届就没有认定学分学时。
        报名前直接问学院团委和教务，以你们这一年的文件为准。
      </p>
    </section>

    <!-- 刚知道要组队 / 选拔 -->
    <section id="start" class="block">
      <div class="block-head">
        <h2><Rocket :size="19" />刚知道要组队，或学院还要选拔？</h2>
        <p>不是你一个人后知后觉。先弄清楚你们学院是“先选人再组队”，还是“自己组队再立项”，今天就能动起来。</p>
      </div>

      <div class="qs-compare">
        <article class="qs-card qs-card--red">
          <span class="qs-tag">情况一</span>
          <h3>学院先选人，再组队</h3>
          <p>通知里出现“报名”“面试/答辩”“选拔”“名额”的，通常是这种：学院先收人，再统一组队。</p>
          <ul>
            <li>先按通知报名，别等队友齐了再报。</li>
            <li>准备 1 分钟自我介绍，再想清楚自己能承担哪项具体工作。</li>
            <li>结果没出之前，不要先买票、先交大额费用。</li>
          </ul>
        </article>
        <article class="qs-card">
          <span class="qs-tag">情况二</span>
          <h3>学生先组队，再立项</h3>
          <p>通知里出现“自由组队”“自主申报”“自行联系实践地”的，通常是这种：队伍要你自己凑。</p>
          <ul>
            <li>先问学院允不允许自由组队、要几个人、要不要指导老师。</li>
            <li>先找指导老师和核心队员，再谈选题、地点和日程。</li>
            <li>没立项、没买保险之前，不要先收钱、先订票。</li>
          </ul>
        </article>
      </div>
      <p class="tip qs-extra">
        <Info :size="15" />
        也有的学院是老师直接建队、按班级或学生组织点名，不一定公开选拔。别自己猜，直接问辅导员或学院团委：“今年我们学院怎么进队？”
        想找队友，可以看看平台组队大厅；但它只是交流，不是报名入口，最终报名、选拔和立项还是找学院团委。
      </p>

      <h3 class="sub-title"><ListChecks :size="17" />今天先做这 4 件事</h3>
      <ol class="qs-steps">
        <li>
          <span class="qs-num">01</span>
          <div>
            <b>先找到“今年”的通知和负责老师</b>
            <p>确认报名截止时间、选拔方式、要交什么材料。群文件、学院公众号、辅导员、团委老师，四个渠道一起找；不要拿往年的通知当今年用。</p>
          </div>
        </li>
        <li>
          <span class="qs-num">02</span>
          <div>
            <b>判断你在哪一步：等选拔，还是自己拉队</b>
            <p>学院先选人的，马上报名并准备面试/答辩；自由组队的，先确认政策，再找指导老师和缺的角色。两条路都不要先买票、先收钱。</p>
          </div>
        </li>
        <li>
          <span class="qs-num">03</span>
          <div>
            <b>给负责老师发一条能让人记住的自我介绍</b>
            <p>写清姓名、年级专业、能不能全程参加、会做什么具体工作、电话。不要只问“老师，带不带我”；老师需要知道你能干什么。</p>
          </div>
        </li>
        <li>
          <span class="qs-num">04</span>
          <div>
            <b>没选上，也要问清下一步</b>
            <p>问能不能做机动队员、其他队缺不缺人、返家乡或个人实践怎么算、下一批什么时候报名。不要因为一次没选上就放弃，也不要相信“付费代报名”。</p>
          </div>
        </li>
      </ol>

      <div class="qs-grid">
        <div class="qs-box">
          <h4>学院选拔通常会看什么</h4>
          <p>不是选“最厉害”的人，更多是看你能不能把一件事做完、能不能跟队伍配合。具体标准以学院通知为准。</p>
          <ul class="qs-chips">
            <li>能否全程参加</li>
            <li>家长是否知情同意</li>
            <li>摄影 / 剪辑 / 文案</li>
            <li>调研 / 访谈</li>
            <li>教学 / 活动执行</li>
            <li>财务 / 后勤</li>
            <li>能不能服从安全安排</li>
          </ul>
        </div>
        <div class="qs-box">
          <h4>给负责老师发这条（可直接改）</h4>
          <p class="qs-script">老师您好，我是XX学院XX专业XX级XXX。看到今年三下乡通知，想报名。我能全程参加X月X日到X月X日；会拍照/剪视频/写推文/记账/做饭（选你真会的），也愿意做调研、后勤或机动。如果需要面试或补人，请告诉我时间地点。我的电话是XXX。</p>
          <p class="qs-small">不要只发“老师，带带我”。把“我是谁、能干什么、能不能全程在”说清楚，比空泛表态有用。</p>
        </div>
      </div>

      <p class="inline-warn">
        <AlertTriangle :size="15" />
        <b>如果报名已经截止：</b>先问能不能补报、做机动队员、随队或等下一批；也可以问其他已经立项的队伍缺不缺人。
        不要相信“付费代报名”“付费保名额”，学院立项和选拔不收费。
      </p>
    </section>

    <!-- 问团委 -->
    <section id="ask" class="block">
      <div class="block-head">
        <h2><Phone :size="19" />去问团委老师，一次问清这 10 件事</h2>
        <p>不要只问“我能参加吗”。带着这张清单去，十分钟能省后面很多来回。</p>
      </div>
      <div class="ask-card">
        <div class="ask-head">
          <span><ClipboardList :size="17" />学院团委 / 辅导员问询清单</span>
          <button type="button" class="mini-btn" @click="copyQuestions">
            <CheckCheck v-if="copied" :size="14" />
            <Copy v-else :size="14" />
            {{ copied ? '已复制' : copyFailed ? '请手动复制' : '复制清单' }}
          </button>
        </div>
        <ol class="ask-list">
          <li v-for="(q, i) in ASK_QUESTIONS" :key="i">
            <span class="ask-num">{{ String(i + 1).padStart(2, '0') }}</span>
            <span>{{ q }}</span>
          </li>
        </ol>
      </div>
      <p class="tip">
        <Info :size="15" />
        老师很忙时，先把问题按顺序发过去，约一个时间当面问；带上纸笔，把答复记下来。
        如果学院政策不清楚，再向校团委实践部确认，不要自己猜。
      </p>
    </section>

    <!-- 全流程 -->
    <section id="process" class="block">
      <div class="block-head">
        <h2><Route :size="19" />从 0 到结项：一条时间线</h2>
        <p>月份是多数学校的节奏，具体截止日期以你们学院通知为准。</p>
      </div>
      <div class="timeline">
        <article v-for="(s, i) in STEPS" :key="s.title" class="step">
          <div class="step-rail" aria-hidden="true">
            <span class="step-dot">{{ i + 1 }}</span>
          </div>
          <div class="step-body">
            <span class="step-month">{{ s.month }}</span>
            <h3>{{ s.title }}</h3>
            <p class="step-lead">{{ s.lead }}</p>
            <ul>
              <li v-for="(t, j) in s.todo" :key="j">{{ t }}</li>
            </ul>
            <div class="step-meta">
              <span><FileCheck2 :size="14" />留下：{{ s.output }}</span>
              <span class="step-pit"><AlertTriangle :size="14" />容易漏：{{ s.pitfall }}</span>
            </div>
          </div>
        </article>
      </div>
    </section>

    <!-- 费用 -->
    <section id="money" class="block">
      <div class="block-head">
        <h2><Wallet :size="19" />钱的事：先问清，再出发</h2>
        <p>三下乡不是都必须自费，也不是都有补贴。先把经费类型问清楚，再决定去多远、去几天；交通和住宿按你们的实际询价规划，不要照搬任何模板价；具体经费类型、报销范围和上限，以学校/学院今年最新通知为准。</p>
      </div>
      <div class="funding">
        <article v-for="f in FUNDING" :key="f.title" class="fund-card">
          <div class="fund-top"><b>{{ f.title }}</b><span>{{ f.tag }}</span></div>
          <p>{{ f.desc }}</p>
          <em>{{ f.good }}</em>
        </article>
      </div>

      <div class="budget-card">
        <div class="budget-head">
          <div>
            <h3><HandCoins :size="17" />自己记一笔账：学院不统一安排时再填</h3>
            <p>如果学院/老师统一安排交通、住宿、实践地或吃饭，这一段直接跳过，按老师通知走；需要自己安排的队伍，只把已经问到的总价记下来。我们不预设人数、天数、几人间，也不替你们选。</p>
          </div>
          <div class="budget-total">
            <span>全队合计（自己填）</span>
            <b>{{ hasAnyCost ? money(totalBudget) : '待填' }}</b>
            <em>只汇总你们填的金额</em>
          </div>
        </div>
        <ol class="budget-steps">
          <li>先看学院是否统一安排；统一安排就按老师通知交信息、买票或等统一购票，不用自己询价订房。</li>
          <li>需要自己安排的队伍，队长先确认最终名单和行程，再买票；不要替还没确认的人先垫票。</li>
          <li>住宿按你们实际人数、性别、预算和老师要求去问：两人间、多人间、整院、学校宿舍都可以问，具体住哪种由队内商量。</li>
          <li>吃饭按食堂、团餐、外卖、自己做或搭伙的实际选择记总价；最后把各项相加，队内商量每人怎么分摊。</li>
        </ol>
        <div class="budget-inputs">
          <label>往返交通（全队总价）<input v-model.number="budget.transport" type="number" min="0" step="0.01" inputmode="decimal" placeholder="填总价" /></label>
          <label>当地交通 / 包车（全队）<input v-model.number="budget.localTransport" type="number" min="0" step="0.01" inputmode="decimal" placeholder="填总价" /></label>
          <label>住宿（全队总价）<input v-model.number="budget.lodging" type="number" min="0" step="0.01" inputmode="decimal" placeholder="填总价" /></label>
          <label>吃饭（全队总价）<input v-model.number="budget.food" type="number" min="0" step="0.01" inputmode="decimal" placeholder="填总价" /></label>
          <label>保险（全队总价）<input v-model.number="budget.insurance" type="number" min="0" step="0.01" inputmode="decimal" placeholder="填总价" /></label>
          <label>药品 / 物料（全队）<input v-model.number="budget.materials" type="number" min="0" step="0.01" inputmode="decimal" placeholder="填总价" /></label>
          <label>打印 / 快递 / 其他（全队）<input v-model.number="budget.other" type="number" min="0" step="0.01" inputmode="decimal" placeholder="填总价" /></label>
          <label>应急机动（全队）<input v-model.number="budget.emergency" type="number" min="0" step="0.01" inputmode="decimal" placeholder="你们自己定" /></label>
        </div>
        <p class="budget-note">
          学院统一安排的部分不要重复填；自己安排的部分，按实际询价记总价即可。
          这个表只是队内记录，不是学校标准，也不是平台报价；要不要预交、每人交多少、怎么多退少补，由你们队内和老师商量。
        </p>
      </div>

      <div class="stay-box meal-box">
        <h3><Utensils :size="17" />吃饭也可以灵活：食堂、团餐、外卖、自己做、搭伙</h3>
        <p class="stay-lead">学院统一安排吃饭的，按老师通知走；下面只是需要自己解决时的选项，不是让你们照这个选。</p>
        <div class="stay-grid">
          <article class="stay-card">
            <b>学校 / 村小食堂</b>
            <p>先问暑期开不开、能不能接待团队、几点开饭、是否收现金或扫码、能不能错峰。</p>
          </article>
          <article class="stay-card">
            <b>乡镇餐馆 / 团餐</b>
            <p>问人均、几桌、能否少辣或清真、有没有素食、能不能开票；先看菜单和价格，再定。</p>
          </article>
          <article class="stay-card">
            <b>点外卖</b>
            <p>先看配送范围能不能到村/住宿点，问清起送价、配送费、最晚下单时间；雨天或偏远村可能送不到。</p>
          </article>
          <article class="stay-card">
            <b>自己做 / 村民家搭伙</b>
            <p>自己做要问厨房、锅具、食材采购和燃气电费；搭伙先问清伙食费、人数、忌口和卫生，不要默认免费。</p>
          </article>
        </div>
        <p class="tip">
          <Info :size="15" />
          不要默认“每人每天固定餐标”，也不要替全队决定吃什么。把食堂、餐馆、外卖、自己做、搭伙的价格和条件发到队群，让大家按自己的情况选；外卖配送费、自己做饭的食材和锅具，记到上面的“打印 / 快递 / 其他”里即可。
        </p>
      </div>

      <div class="stay-box">
        <h3><Home :size="17" />住宿没有标准答案：先看学院是否统一安排</h3>
        <p class="stay-lead">学院统一安排住宿的，跟着老师通知走，不用自己找民宿；需要自己订的，再看下面几种可能。两人间通常是为了省钱，也有人一间住多人、整院或住学校宿舍；具体住哪种、几人间，由你们队内和老师定。</p>
        <div class="stay-grid">
          <article class="stay-card">
            <b>学校宿舍 / 实践基地</b>
            <p>学院统一安排时最常见；如果自己联系，问清是否收费、几人间、被褥洗漱是否提供、洗澡和用电怎么解决、男女是否分区。</p>
          </article>
          <article class="stay-card">
            <b>村委 / 村小安排</b>
            <p>不是“到了就有”，要提前确认房间、床位、门锁、厕所、蚊虫和夜间安全，并让学院团委知情。</p>
          </article>
          <article class="stay-card">
            <b>民宿 / 农家乐</b>
            <p>两人间、多人间、整院都有可能；按你们人数、性别、预算和老师要求问，能不能接待团队、加床、含早、开票、退改。</p>
          </article>
          <article class="stay-card">
            <b>县城酒店 / 宾馆</b>
            <p>有人为了洗澡和安全住县城，有人为了省时间住村里；把每天往返时间和包车费算进去，再自己选。</p>
          </article>
        </div>
        <h4>订之前，电话或微信问清这 10 句</h4>
        <ol class="stay-ask">
          <li>你们能接待 X 人团队吗？房间是几人间，能不能加床？</li>
          <li>X 月 X 日住到 X 月 X 日，一共几晚，每晚多少钱，有没有清洁费、早餐费、空调费？</li>
          <li>有没有独立卫浴、热水、门锁、消防通道？最近卫生院、派出所、超市在哪？</li>
          <li>能不能开住宿发票？发票抬头和税点怎么开？学校报销需要入住清单吗？</li>
          <li>定金多少、尾款怎么付、最晚什么时候可以免费取消？</li>
          <li>团队入住要不要登记身份证、介绍信或接收证明？</li>
          <li>晚上最晚几点到店？到村/到店有没有人接？能不能发定位和门头照片？</li>
          <li>有没有停车位？包车能不能开到门口？山路夜间能不能走？</li>
          <li>能不能代订早饭或团餐？附近有没有干净、价格透明的饭馆？</li>
          <li>如果天气、路况或学校政策变化，能不能改期或退订？</li>
        </ol>
        <p class="tip">
          <Info :size="15" />
          不要只看平台图片就下单。让对方发房间视频、门头和定位，保留订单、聊天记录和付款凭证；尽量选退改规则清楚、能开票的住处。暑期旺季和节假日要更早问，出发前 3 天再确认一次房态和最晚到店时间。具体住哪种、几人间，由你们队内和老师定。
        </p>
      </div>

      <div class="money-rules">
        <h3><ShieldCheck :size="17" />不管谁出钱，这几条规矩先立好</h3>
        <ul>
          <li v-for="(r, i) in MONEY_RULES" :key="i">{{ r }}</li>
        </ul>
      </div>
    </section>

    <!-- 分工 -->
    <section id="roles" class="block">
      <div class="block-head">
        <h2><Users :size="19" />分工：不是“谁有空谁干”</h2>
        <p>每件事都要有一个名字。小队伍可以兼岗，但安全和财务不要都压在队长一个人身上。</p>
      </div>
      <div class="role-table">
        <div class="role-row role-head">
          <span>角色</span><span>主要职责</span><span>谁备份</span><span>留什么痕</span>
        </div>
        <div v-for="r in ROLES" :key="r.role" class="role-row">
          <b>{{ r.role }}</b>
          <span>{{ r.duty }}</span>
          <span>{{ r.backup }}</span>
          <span>{{ r.proof }}</span>
        </div>
      </div>
      <p class="tip">
        <Info :size="15" />
        第一次带队，建议每天晚饭后开 10 分钟站会：今天做了什么、明天谁负责什么、有没有人身体不舒服。
        谁都不能单独行动，安全员有权叫停任何有风险的活动。
      </p>
    </section>

    <!-- 对接当地 -->
    <section id="contact" class="block">
      <div class="block-head">
        <h2><Landmark :size="19" />对接当地：先找团委，再找村</h2>
        <p>不要到了村口才打电话。提前对接，决定你们有没有人接、有没有地方住、活动能不能落地。</p>
      </div>
      <div class="contact-chain">
        <div v-for="(c, i) in CONTACT_CHAIN" :key="c.step" class="contact-node">
          <span class="contact-step">{{ c.step }}</span>
          <b>{{ c.title }}</b>
          <em>{{ c.who }}</em>
          <p>{{ c.why }}</p>
          <ArrowRight v-if="i < CONTACT_CHAIN.length - 1" :size="16" class="contact-arrow" />
        </div>
      </div>

      <div class="contact-grid">
        <div class="contact-box">
          <h3><Phone :size="16" />怎么开口</h3>
          <ul>
            <li v-for="(t, i) in CONTACT_TIPS" :key="i">{{ t }}</li>
          </ul>
        </div>
        <div class="contact-box script-box">
          <h3><MessageCircle :size="16" />电话/微信话术（可直接改）</h3>
          <p>{{ CONTACT_SCRIPT }}</p>
          <span>要点：身份、时间、人数、活动、需要对方支持什么、你的电话。</span>
        </div>
      </div>

      <p class="inline-warn">
        <AlertTriangle :size="15" />
        去什么地方，就联系那里的相关负责同志：县/区团委、乡镇团委、村支书/村主任、村小校长、合作社负责人。
        不要只联系一个“熟人”就出发，也不要把当地团委当成“必须接待你们”的机构。
      </p>
    </section>

    <!-- 怎么去 -->
    <section id="travel" class="block">
      <div class="block-head">
        <h2><Bus :size="19" />怎么去：大交通 + 最后一段</h2>
        <p>学院统一安排交通、住宿和实践地的，按老师通知走，不用自己订；需要自己走的，再看下面几种方式，最后一段最容易被低估。</p>
      </div>
      <div class="travel-grid">
        <div v-for="t in TRAVEL" :key="t.title" class="travel-card">
          <span class="travel-icon"><component :is="t.icon" :size="18" /></span>
          <b>{{ t.title }}</b>
          <p>{{ t.desc }}</p>
        </div>
      </div>
      <div class="travel-notes">
        <h3><MapPin :size="17" />出发前必须确认的 6 件事</h3>
        <ul>
          <li v-for="(t, i) in TRAVEL_NOTES" :key="i">{{ t }}</li>
        </ul>
      </div>
      <div class="pack-mini">
        <span><Backpack :size="16" />随身包：身份证、手机、充电宝、少量现金、雨具、常用药、纸质应急联络表</span>
        <span><CloudRain :size="16" />天气：山区天气变化快，雨衣比伞好用；暴雨、塌方、涉水路段不冒险</span>
      </div>
    </section>

    <!-- 药箱健康 -->
    <section id="health" class="block">
      <div class="block-head">
        <h2><Pill :size="19" />药箱与健康：带什么、怎么用</h2>
        <p>团队药箱只处理常见小问题，不替代医院。处方药、儿童、孕妇、慢病人群先问医生或药师。</p>
      </div>
      <div class="med-grid">
        <div v-for="m in MED_KIT" :key="m.title" class="med-card">
          <span class="med-icon"><component :is="m.icon" :size="17" /></span>
          <div>
            <b>{{ m.title }}</b>
            <p>{{ m.items }}</p>
            <em>{{ m.note }}</em>
          </div>
        </div>
      </div>
      <div class="red-flags">
        <h3><AlertTriangle :size="17" />出现这些情况，不要硬扛，直接就医 / 打 120</h3>
        <ul>
          <li v-for="(r, i) in MED_RED_FLAGS" :key="i">{{ r }}</li>
        </ul>
        <p>
          蛇咬伤：远离蛇、记住特征、减少活动、取下饰品，<b>不要切开、不要吸毒、不要扎止血带</b>，尽快送医。
          中暑昏迷：移到阴凉处、解开衣物、物理降温，立即打 120。
        </p>
      </div>
      <div class="health-notes">
        <span><Utensils :size="15" />喝开水或瓶装水，不吃生冷和来源不明的路边摊，饭前洗手。</span>
        <span><Bug :size="15" />蚊虫多的地区穿长袖长裤，睡觉用蚊帐/蚊香液，返程后注意发热。</span>
        <span><HeartHandshake :size="15" />高温、疲劳、想家都正常。队长每天问一句，不要让人硬撑。</span>
      </div>
    </section>

    <!-- 安全底线 -->
    <section id="safety" class="block">
      <div class="block-head">
        <h2><ShieldCheck :size="19" />安全底线：这 10 条不要破</h2>
        <p>下面每一条，都是往届队伍真实踩过的坑。出发前让每个人读一遍。</p>
      </div>
      <ol class="safety-list">
        <li v-for="(s, i) in SAFETY" :key="i">
          <span>{{ String(i + 1).padStart(2, '0') }}</span>
          <p>{{ s }}</p>
        </li>
      </ol>
      <div class="emergency-card">
        <h3><Phone :size="17" />做一张纸质应急卡，每人一份</h3>
        <div class="emergency-grid">
          <span>110 / 120 / 119</span>
          <span>校团委 / 学院团委电话</span>
          <span>指导教师电话</span>
          <span>队长 / 安全员电话</span>
          <span>当地团委 / 村书记电话</span>
          <span>最近卫生院 / 派出所地址</span>
          <span>住宿地址和房东电话</span>
          <span>个人过敏史 / 紧急联系人</span>
        </div>
        <p>手机存一份，包里放一份纸质的；信号不好时，纸质卡能救命。</p>
      </div>
    </section>

    <!-- 出发清单 -->
    <section id="pack" class="block">
      <div class="block-head">
        <h2><ListChecks :size="19" />出发前清单</h2>
        <p>勾选会存在本机，队长可以边收行李边核对。<b>{{ packingDone }}/{{ packingTotal }}</b></p>
      </div>
      <div class="pack-bar"><i :style="{ width: (packingDone / packingTotal * 100) + '%' }"></i></div>
      <div class="pack-groups">
        <div v-for="g in PACKING" :key="g.id" class="pack-group">
          <h3>{{ g.title }}</h3>
          <label
            v-for="(item, i) in g.items"
            :key="g.id + i"
            class="pack-row"
            :class="{ on: checked[g.id + '-' + i] }"
          >
            <input type="checkbox" :checked="!!checked[g.id + '-' + i]" @change="togglePack(g.id + '-' + i)" />
            <span class="pack-box"><Check :size="12" :stroke-width="3" /></span>
            <span>{{ item }}</span>
          </label>
        </div>
      </div>
    </section>

    <!-- 常见问题 -->
    <section id="faq" class="block">
      <div class="block-head">
        <h2><BookOpen :size="19" />新人最常问的 11 个问题</h2>
        <p>如果这里没有你的问题，去交流社区发帖，把学校、专业和卡住的地方写清楚。</p>
      </div>
      <div class="faq">
        <article v-for="(f, i) in FAQ" :key="i" class="faq-item" :class="{ open: openFaq === i }">
          <button type="button" class="faq-q" @click="openFaq = openFaq === i ? -1 : i">
            <span>{{ f.q }}</span>
            <ChevronDown :size="17" />
          </button>
          <div v-show="openFaq === i" class="faq-a">{{ f.a }}</div>
        </article>
      </div>
    </section>

    <section class="cta">
      <h2>下一步，不要一个人瞎猜</h2>
      <p>
        先去问学院团委今年的形式和政策，再回来看流程和预算。
        平台上的实践档案、组队大厅和交流社区，可以帮你找到前人的做法和同路人。
      </p>
      <div class="cta-btns">
        <router-link to="/guide" class="btn-primary">看立项指南</router-link>
        <router-link to="/practices" class="btn-ghost">看往届实践档案</router-link>
        <router-link to="/teams" class="btn-ghost">去组队大厅</router-link>
        <router-link to="/forum" class="btn-ghost">去交流社区</router-link>
      </div>
      <p class="cta-note">
        再次提醒：本平台只用于交流、经验分享和资料参考，不是三下乡报名入口；
        具体政策以学校及学院团委最新通知为准。
      </p>
    </section>
  </div>
</template>

<style scoped>
.page.wide { max-width: 880px; padding: 26px 16px 72px; }

/* —— 头部 —— */
.hero { margin-bottom: 18px; }
.hero-top { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-bottom: 10px; }
.hero-badge {
  display: inline-flex; align-items: center; padding: 3px 9px;
  border: 1px solid rgba(200, 16, 46, .35); border-radius: 4px;
  color: var(--c-red); font-size: 12px; font-weight: 700; letter-spacing: .12em;
  background: rgba(200, 16, 46, .04);
}
.hero-kicker { font-size: 12px; color: var(--c-text-mute); letter-spacing: .06em; }
.hero-title {
  font-family: var(--font-display, inherit); font-size: 32px; font-weight: 600;
  letter-spacing: .02em; margin: 0 0 10px; color: var(--c-text); line-height: 1.3;
}
.hero-sub { font-size: 15px; line-height: 1.8; color: var(--c-text-soft); margin: 0 0 16px; max-width: 720px; }
.hero-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.hero-actions .btn-primary, .hero-actions .btn-ghost { display: inline-flex; align-items: center; gap: 6px; }
.hero-note {
  display: flex; gap: 8px; align-items: flex-start;
  font-size: 12.5px; line-height: 1.75; color: #8A6212;
  background: rgba(180, 130, 40, .09); border: 1px solid rgba(180, 130, 40, .18);
  border-radius: 10px; padding: 10px 12px; margin: 0;
}
.hero-note svg { flex: none; margin-top: 2px; }
.hero-note b { color: #6F4E0E; }

/* —— 页内导航 —— */
.toc {
  position: sticky; top: 68px; z-index: 20;
  display: flex; gap: 7px; overflow-x: auto; padding: 9px 2px;
  margin: 0 0 22px; background: var(--c-bg, #F7F3EA);
  background: color-mix(in srgb, var(--c-bg, #F7F3EA) 90%, transparent);
  backdrop-filter: blur(8px); border-bottom: 1px solid var(--c-line-soft, var(--c-line));
  scrollbar-width: none;
}
.toc::-webkit-scrollbar { display: none; }
.toc a {
  flex: none; padding: 5px 10px; border-radius: 999px;
  border: 1px solid var(--c-line); color: var(--c-text-soft);
  font-size: 12px; white-space: nowrap; text-decoration: none;
}
.toc a:hover { color: var(--c-red); border-color: rgba(200, 16, 46, .35); }

/* —— 通用块 —— */
.block { margin-bottom: 34px; scroll-margin-top: 118px; }
.block-head { margin-bottom: 14px; }
.block-head h2 {
  display: flex; align-items: center; gap: 7px;
  font-family: var(--font-display, inherit); font-size: 19px; font-weight: 600;
  margin: 0 0 5px; color: var(--c-text);
}
.block-head h2 svg { color: var(--c-red); }
.block-head p { font-size: 13px; line-height: 1.7; color: var(--c-text-soft); margin: 0; }
.sub-title {
  display: flex; align-items: center; gap: 7px;
  font-size: 15px; font-weight: 600; margin: 24px 0 10px; color: var(--c-text);
}
.sub-title svg { color: var(--c-red); }

/* —— 六问卡片 —— */
.fact-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.fact {
  border: 1px solid var(--c-line); border-radius: 12px; padding: 13px 14px;
  background: var(--c-card); display: grid; grid-template-columns: 30px 1fr; gap: 3px 9px;
}
.fact-icon {
  grid-row: span 2; width: 30px; height: 30px; border-radius: 8px;
  display: grid; place-items: center; color: var(--c-red); background: var(--c-red-soft);
}
.fact b { font-size: 13.5px; color: var(--c-text); }
.fact p { font-size: 12.5px; line-height: 1.7; color: var(--c-text-soft); margin: 0; }

/* —— 两种形式 —— */
.forms { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.form-card {
  border: 1px solid var(--c-line); border-radius: 14px; background: var(--c-card);
  padding: 15px 16px; border-top: 3px solid var(--c-red);
}
.form-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.form-tag {
  font-size: 10.5px; color: #fff; background: var(--c-red); border-radius: 3px; padding: 1px 5px;
}
.form-who { font-size: 11.5px; color: var(--c-text-mute); }
.form-card h4 { font-size: 16px; margin: 0 0 9px; color: var(--c-text); }
.form-card ol { margin: 0 0 10px; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; }
.form-card li { font-size: 13px; line-height: 1.7; color: var(--c-text); }
.form-note {
  margin: 0; padding: 8px 10px; border-radius: 8px;
  background: rgba(46, 107, 79, .07); color: var(--c-green);
  font-size: 12px; line-height: 1.7;
}

/* —— 刚知道要组队 / 选拔 —— */
.qs-compare { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.qs-card {
  border: 1px solid var(--c-line); border-radius: 14px; background: var(--c-card);
  padding: 15px 16px;
}
.qs-card--red { border-top: 3px solid var(--c-red); }
.qs-tag {
  display: inline-block; font-size: 10.5px; color: var(--c-red);
  background: var(--c-red-soft); border-radius: 3px; padding: 1px 6px;
}
.qs-card h3 { font-size: 16px; margin: 7px 0 7px; color: var(--c-text); }
.qs-card p { font-size: 12.5px; line-height: 1.75; color: var(--c-text-soft); margin: 0 0 8px; }
.qs-card ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
.qs-card li { font-size: 12.5px; line-height: 1.7; color: var(--c-text); }
.qs-extra { margin-top: 10px; }
.qs-steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.qs-steps li {
  display: flex; gap: 10px; align-items: flex-start;
  border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-card);
  padding: 13px 14px;
}
.qs-num {
  flex: none; width: 28px; height: 28px; border-radius: 8px;
  display: grid; place-items: center;
  background: var(--c-red-soft); color: var(--c-red);
  font-size: 11px; font-weight: 700;
}
.qs-steps b { font-size: 13.5px; color: var(--c-text); }
.qs-steps p { margin: 4px 0 0; font-size: 12.5px; line-height: 1.75; color: var(--c-text-soft); }
.qs-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; }
.qs-box {
  border: 1px solid var(--c-line); border-radius: 12px; padding: 14px 15px;
  background: rgba(200, 16, 46, .02);
}
.qs-box h4 { margin: 0 0 7px; font-size: 14px; color: var(--c-text); }
.qs-box p { margin: 0; font-size: 12.5px; line-height: 1.75; color: var(--c-text-soft); }
.qs-chips { list-style: none; display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 0; padding: 0; }
.qs-chips li {
  font-size: 11.5px; color: var(--c-text-soft); border: 1px solid var(--c-line);
  border-radius: 999px; padding: 3px 8px; background: var(--c-card);
}
.qs-script {
  margin: 8px 0 0 !important; padding: 10px 11px; border-left: 3px solid var(--c-red);
  border-radius: 8px; background: var(--c-card); color: var(--c-text) !important;
}
.qs-small { margin: 8px 0 0 !important; font-size: 11.5px !important; color: var(--c-text-mute) !important; }

/* —— 提示条 —— */
.inline-warn {
  display: flex; gap: 7px; align-items: flex-start;
  margin: 12px 0 0; padding: 10px 12px; border-radius: 9px;
  background: rgba(180, 130, 40, .09); color: #8A6212;
  font-size: 12.5px; line-height: 1.75;
}
.inline-warn svg { flex: none; margin-top: 2px; }
.inline-warn b { color: #6F4E0E; }
.tip {
  display: flex; gap: 7px; align-items: flex-start;
  margin: 12px 0 0; color: var(--c-text-mute); font-size: 12.5px; line-height: 1.75;
}
.tip svg { flex: none; margin-top: 2px; }
.hero-tip {
  margin-top: 10px; padding: 10px 12px; border: 1px solid var(--c-line);
  border-radius: 10px; background: rgba(200, 16, 46, .03);
}

/* —— 问团委 —— */
.ask-card { border: 1px solid var(--c-line); border-radius: 14px; background: var(--c-card); overflow: hidden; }
.ask-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 12px 15px; border-bottom: 1px dashed var(--c-line);
  background: rgba(200, 16, 46, .035);
}
.ask-head > span { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600; }
.ask-head svg { color: var(--c-red); }
.mini-btn {
  display: inline-flex; align-items: center; gap: 5px; flex: none;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft);
  border-radius: 7px; padding: 5px 8px; font-size: 11.5px; cursor: pointer;
}
.mini-btn:hover { color: var(--c-red); border-color: rgba(200, 16, 46, .35); }
.ask-list { list-style: none; margin: 0; padding: 6px 15px 12px; }
.ask-list li { display: flex; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--c-line-soft, var(--c-line)); }
.ask-list li:last-child { border-bottom: 0; }
.ask-num { flex: none; color: var(--c-red); font-size: 11px; font-weight: 700; padding-top: 2px; }
.ask-list li span:last-child { font-size: 13px; line-height: 1.7; color: var(--c-text); }

/* —— 时间线 —— */
.timeline { display: flex; flex-direction: column; }
.step { display: flex; gap: 12px; }
.step-rail { width: 24px; flex: none; position: relative; display: flex; justify-content: center; }
.step-rail::before {
  content: ''; position: absolute; top: 26px; bottom: -2px; width: 1px; background: var(--c-line);
}
.step:last-child .step-rail::before { display: none; }
.step-dot {
  width: 24px; height: 24px; border-radius: 50%; flex: none; z-index: 1;
  display: grid; place-items: center; font-size: 11px; font-weight: 700;
  color: var(--c-red); background: var(--c-card); border: 1.5px solid rgba(200, 16, 46, .45);
}
.step-body { padding: 0 0 22px; min-width: 0; flex: 1; }
.step-month { font-size: 11px; color: var(--c-text-mute); letter-spacing: .06em; }
.step-body h3 { font-size: 15.5px; margin: 2px 0 4px; color: var(--c-text); }
.step-lead { font-size: 13px; line-height: 1.7; color: var(--c-text-soft); margin: 0 0 8px; }
.step-body ul { margin: 0 0 9px; padding-left: 17px; display: flex; flex-direction: column; gap: 5px; }
.step-body li { font-size: 13px; line-height: 1.7; color: var(--c-text); }
.step-meta { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; line-height: 1.65; }
.step-meta > span { display: flex; gap: 5px; align-items: flex-start; color: var(--c-green); }
.step-meta svg { flex: none; margin-top: 1px; }
.step-meta .step-pit { color: #8A6212; }

/* —— 费用 —— */
.funding { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.fund-card { border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-card); padding: 13px 14px; }
.fund-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 7px; }
.fund-top b { font-size: 13.5px; }
.fund-top span { font-size: 10.5px; color: var(--c-text-mute); border: 1px solid var(--c-line); border-radius: 3px; padding: 0 4px; }
.fund-card p { font-size: 12.5px; line-height: 1.7; color: var(--c-text-soft); margin: 0 0 7px; }
.fund-card em { font-style: normal; font-size: 11.5px; line-height: 1.65; color: var(--c-green); }

.budget-card {
  margin-top: 12px; border: 1px solid var(--c-line); border-radius: 14px;
  background: linear-gradient(160deg, rgba(200, 16, 46, .04), rgba(180, 130, 40, .05));
  padding: 16px;
}
.budget-head { display: flex; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin-bottom: 12px; }
.budget-head h3 { display: flex; align-items: center; gap: 7px; font-size: 14.5px; margin: 0 0 4px; }
.budget-head h3 svg { color: var(--c-red); }
.budget-head p { font-size: 11.5px; line-height: 1.65; color: var(--c-text-mute); margin: 0; }
.budget-total { text-align: right; flex: none; }
.budget-total span { display: block; font-size: 11px; color: var(--c-text-mute); }
.budget-total b { display: block; font-size: 23px; color: var(--c-red); line-height: 1.2; }
.budget-total em { font-style: normal; font-size: 11px; color: var(--c-text-soft); }
.budget-inputs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.budget-inputs label { display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: var(--c-text-mute); }
.budget-inputs input {
  width: 100%; box-sizing: border-box; border: 1px solid var(--c-line);
  border-radius: 7px; background: var(--c-card); color: var(--c-text);
  padding: 6px 7px; font-size: 12.5px; outline: none;
}
.budget-inputs input:focus { border-color: rgba(200, 16, 46, .45); }
.budget-steps { margin: 0 0 12px; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
.budget-steps li { font-size: 11.5px; line-height: 1.65; color: var(--c-text-soft); }
.budget-note { font-size: 11px; line-height: 1.65; color: var(--c-text-mute); margin: 10px 0 0; }

.stay-box { margin-top: 14px; border: 1px solid var(--c-line); border-radius: 14px; background: var(--c-card); padding: 15px; }
.stay-box h3 { display: flex; align-items: center; gap: 7px; font-size: 14.5px; margin: 0 0 5px; }
.stay-box h3 svg { color: var(--c-red); }
.stay-lead { font-size: 11.5px; line-height: 1.7; color: var(--c-text-mute); margin: 0 0 10px; }
.stay-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 9px; margin: 12px 0 14px; }
.stay-card { border: 1px solid var(--c-line-soft, var(--c-line)); border-radius: 10px; padding: 10px 11px; background: rgba(200, 16, 46, .02); }
.stay-card b { font-size: 12.5px; color: var(--c-text); }
.stay-card p { margin: 4px 0 0; font-size: 11.5px; line-height: 1.7; color: var(--c-text-soft); }
.stay-box h4 { font-size: 12.5px; margin: 0 0 5px; color: var(--c-text); }
.stay-ask { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
.stay-ask li { font-size: 11.5px; line-height: 1.65; color: var(--c-text-soft); }

.money-rules { margin-top: 14px; border-left: 3px solid var(--c-green); padding: 2px 0 2px 13px; }
.money-rules h3 { display: flex; align-items: center; gap: 6px; font-size: 14px; margin: 0 0 7px; }
.money-rules h3 svg { color: var(--c-green); }
.money-rules ul { margin: 0; padding-left: 17px; display: flex; flex-direction: column; gap: 5px; }
.money-rules li { font-size: 12.5px; line-height: 1.7; color: var(--c-text); }

/* —— 分工表 —— */
.role-table { border: 1px solid var(--c-line); border-radius: 12px; overflow: hidden; background: var(--c-card); }
.role-row { display: grid; grid-template-columns: 96px 1.6fr .7fr 1.1fr; gap: 10px; padding: 9px 13px; border-bottom: 1px solid var(--c-line-soft, var(--c-line)); align-items: start; }
.role-row:last-child { border-bottom: 0; }
.role-row span, .role-row b { font-size: 12px; line-height: 1.6; color: var(--c-text-soft); }
.role-row b { color: var(--c-text); font-size: 12.5px; }
.role-head { background: rgba(200, 16, 46, .04); }
.role-head span { color: var(--c-text-mute); font-size: 11px; font-weight: 600; }

/* —— 对接 —— */
.contact-chain { display: flex; align-items: stretch; gap: 8px; margin-bottom: 13px; }
.contact-node {
  flex: 1; position: relative; border: 1px solid var(--c-line); border-radius: 11px;
  background: var(--c-card); padding: 11px 11px 10px; min-width: 0;
}
.contact-step { font-size: 10px; font-weight: 700; color: var(--c-red); letter-spacing: .08em; }
.contact-node b { display: block; font-size: 12.5px; margin: 2px 0 3px; color: var(--c-text); }
.contact-node em { display: block; font-style: normal; font-size: 10.5px; line-height: 1.55; color: var(--c-text-mute); }
.contact-node p { font-size: 11px; line-height: 1.6; color: var(--c-text-soft); margin: 6px 0 0; }
.contact-arrow { position: absolute; right: -14px; top: 50%; transform: translateY(-50%); color: var(--c-text-mute); z-index: 1; }
.contact-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.contact-box { border: 1px solid var(--c-line); border-radius: 11px; background: var(--c-card); padding: 13px 14px; }
.contact-box h3 { display: flex; align-items: center; gap: 6px; font-size: 13.5px; margin: 0 0 7px; }
.contact-box h3 svg { color: var(--c-red); }
.contact-box ul { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 5px; }
.contact-box li { font-size: 12px; line-height: 1.7; color: var(--c-text-soft); }
.script-box p { font-size: 12px; line-height: 1.8; color: var(--c-text); background: rgba(200, 16, 46, .035); border-radius: 8px; padding: 9px 10px; margin: 0 0 7px; }
.script-box span { font-size: 11px; line-height: 1.6; color: var(--c-text-mute); }

/* —— 交通 —— */
.travel-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.travel-card { border: 1px solid var(--c-line); border-radius: 11px; background: var(--c-card); padding: 12px 13px; display: grid; grid-template-columns: 28px 1fr; gap: 2px 8px; }
.travel-icon { grid-row: span 2; width: 28px; height: 28px; border-radius: 7px; background: var(--c-red-soft); color: var(--c-red); display: grid; place-items: center; }
.travel-card b { font-size: 13px; }
.travel-card p { font-size: 12px; line-height: 1.7; color: var(--c-text-soft); margin: 0; }
.travel-notes { margin-top: 13px; border: 1px dashed var(--c-line); border-radius: 11px; padding: 12px 14px; }
.travel-notes h3 { display: flex; align-items: center; gap: 6px; font-size: 13px; margin: 0 0 7px; }
.travel-notes h3 svg { color: var(--c-red); }
.travel-notes ul { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 5px; }
.travel-notes li { font-size: 12px; line-height: 1.7; color: var(--c-text-soft); }
.pack-mini { display: flex; flex-direction: column; gap: 5px; margin-top: 10px; }
.pack-mini span { display: flex; gap: 6px; align-items: flex-start; font-size: 11.5px; line-height: 1.65; color: var(--c-text-mute); }
.pack-mini svg { flex: none; margin-top: 1px; color: var(--c-green); }

/* —— 药箱 —— */
.med-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
.med-card { display: flex; gap: 9px; border: 1px solid var(--c-line); border-radius: 10px; background: var(--c-card); padding: 11px 12px; }
.med-icon { flex: none; width: 28px; height: 28px; border-radius: 7px; background: rgba(46, 107, 79, .08); color: var(--c-green); display: grid; place-items: center; }
.med-card b { display: block; font-size: 12.5px; margin-bottom: 2px; }
.med-card p { font-size: 11.5px; line-height: 1.65; color: var(--c-text-soft); margin: 0 0 3px; }
.med-card em { font-style: normal; font-size: 10.5px; line-height: 1.55; color: var(--c-text-mute); }
.red-flags { margin-top: 12px; border: 1px solid rgba(200, 16, 46, .2); border-radius: 11px; background: rgba(200, 16, 46, .035); padding: 12px 14px; }
.red-flags h3 { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--c-red); margin: 0 0 7px; }
.red-flags ul { margin: 0 0 7px; padding-left: 17px; display: flex; flex-direction: column; gap: 4px; }
.red-flags li { font-size: 12px; line-height: 1.65; color: var(--c-text); }
.red-flags p { font-size: 11.5px; line-height: 1.7; color: var(--c-text-soft); margin: 0; }
.health-notes { display: flex; flex-direction: column; gap: 5px; margin-top: 10px; }
.health-notes span { display: flex; gap: 6px; align-items: flex-start; font-size: 11.5px; line-height: 1.65; color: var(--c-text-mute); }
.health-notes svg { flex: none; margin-top: 1px; color: var(--c-green); }

/* —— 安全 —— */
.safety-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 7px 14px; }
.safety-list li { display: flex; gap: 8px; align-items: flex-start; padding: 7px 0; border-bottom: 1px solid var(--c-line-soft, var(--c-line)); }
.safety-list li > span { flex: none; font-size: 10px; font-weight: 700; color: var(--c-red); padding-top: 3px; }
.safety-list p { font-size: 12.5px; line-height: 1.7; color: var(--c-text); margin: 0; }
.emergency-card { margin-top: 14px; border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-card); padding: 14px; }
.emergency-card h3 { display: flex; align-items: center; gap: 6px; font-size: 13.5px; margin: 0 0 9px; }
.emergency-card h3 svg { color: var(--c-red); }
.emergency-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; }
.emergency-grid span { font-size: 12px; color: var(--c-text-soft); padding: 4px 0; border-bottom: 1px dashed var(--c-line-soft, var(--c-line)); }
.emergency-card > p { font-size: 11px; color: var(--c-text-mute); margin: 9px 0 0; }

/* —— 清单 —— */
.pack-bar { height: 3px; border-radius: 2px; background: var(--c-line-soft, var(--c-line)); overflow: hidden; margin: -5px 0 15px; }
.pack-bar i { display: block; height: 100%; background: var(--c-green); border-radius: 2px; transition: width .25s; }
.pack-groups { display: grid; grid-template-columns: 1fr 1fr; gap: 13px 18px; }
.pack-group h3 { font-size: 12px; font-weight: 600; color: var(--c-text-mute); letter-spacing: .06em; margin: 0 0 4px 2px; }
.pack-row { display: flex; align-items: flex-start; gap: 8px; padding: 6px 7px; border-radius: 7px; cursor: pointer; position: relative; }
.pack-row:hover { background: rgba(0, 0, 0, .025); }
.pack-row input { position: absolute; opacity: 0; width: 0; height: 0; }
.pack-row:has(input:focus-visible) { outline: 2px solid var(--c-green); outline-offset: 2px; }
.pack-box { width: 17px; height: 17px; flex: none; border-radius: 4px; border: 1.5px solid rgba(145, 138, 126, .62); background: var(--c-card); display: grid; place-items: center; color: transparent; margin-top: 1px; transition: all .15s; }
.pack-row.on .pack-box { background: var(--c-green); border-color: var(--c-green); color: #fff; }
.pack-row > span:last-child { font-size: 12.5px; line-height: 1.65; color: var(--c-text); }
.pack-row.on > span:last-child { color: var(--c-text-mute); text-decoration: line-through; text-decoration-color: var(--c-line); }

/* —— FAQ —— */
.faq { border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-card); overflow: hidden; }
.faq-item { border-bottom: 1px solid var(--c-line-soft, var(--c-line)); }
.faq-item:last-child { border-bottom: 0; }
.faq-q { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; background: none; border: 0; padding: 11px 13px; text-align: left; cursor: pointer; }
.faq-q span { font-size: 12.5px; line-height: 1.6; color: var(--c-text); font-weight: 500; }
.faq-q svg { flex: none; color: var(--c-text-mute); transition: transform .2s; }
.faq-item.open .faq-q svg { transform: rotate(180deg); }
.faq-a { padding: 0 13px 12px; font-size: 12.5px; line-height: 1.8; color: var(--c-text-soft); }

/* —— 收尾 —— */
.cta {
  margin-top: 6px; padding: 24px 20px; border-radius: 16px;
  background: linear-gradient(160deg, rgba(200, 16, 46, .06), rgba(180, 130, 40, .05));
  border: 1px solid var(--c-line); text-align: center;
}
.cta h2 { font-family: var(--font-display, inherit); font-size: 21px; margin: 0 0 8px; }
.cta p { font-size: 13px; line-height: 1.75; color: var(--c-text-soft); margin: 0 auto 14px; max-width: 620px; }
.cta-btns { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.cta-note { font-size: 11.5px; color: var(--c-text-mute); margin: 15px 0 0 !important; }

@media (max-width: 720px) {
  .page.wide { padding: 20px 13px 64px; }
  .hero-title { font-size: 27px; }
  .fact-grid, .forms, .funding, .contact-grid, .travel-grid, .med-grid, .safety-list, .pack-groups, .emergency-grid, .stay-grid, .qs-compare, .qs-steps, .qs-grid { grid-template-columns: 1fr; }
  .contact-chain { flex-direction: column; gap: 7px; }
  .contact-arrow { position: static; transform: rotate(90deg); align-self: center; }
  .budget-inputs { grid-template-columns: 1fr 1fr; }
  .role-row { grid-template-columns: 76px 1fr; gap: 4px 10px; }
  .role-row span:nth-child(3), .role-row span:nth-child(4) { display: none; }
  .toc { top: 56px; }
  .block { scroll-margin-top: 105px; }
}

@media print {
  .toc, .hero-actions, .mini-btn, .cta-btns { display: none !important; }
  .page.wide { max-width: none; padding: 0; }
  .block { break-inside: avoid; margin-bottom: 18px; }
  .hero-note, .inline-warn, .tip { break-inside: avoid; }
  .hero-title { font-size: 24px; }
  .hero-sub { font-size: 12px; }
  .fact, .form-card, .ask-card, .fund-card, .budget-card, .role-table, .contact-box, .travel-card, .med-card, .emergency-card, .faq, .qs-card, .qs-steps li, .qs-box { break-inside: avoid; }
}
</style>
