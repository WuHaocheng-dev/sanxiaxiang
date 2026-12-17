<script setup>
/**
 * 新人专区的前两段：先搞懂「三下乡是什么」、刚知道要组队时先做什么。
 * 从 NewcomerView 原样搬出，纯展示，不持有跨段状态。
 */
import {
  Compass, Users, School, AlertTriangle, Info, Rocket, ListChecks,
  CalendarDays, MapPin, Wallet, HeartHandshake
} from 'lucide-vue-next'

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
</script>

<template>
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
</template>

<style scoped>
/* —— 通用块（与本页其他段落保持同一套视觉） —— */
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
  font-size: 11.5px; color: #fff; background: var(--c-red); border-radius: 3px; padding: 1px 5px;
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
  display: inline-block; font-size: 11.5px; color: var(--c-red);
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
  font-size: 11.5px; font-weight: 700;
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

@media (max-width: 720px) {
  .fact-grid, .forms, .qs-compare, .qs-steps, .qs-grid { grid-template-columns: 1fr; }
  .block { scroll-margin-top: 105px; }
}

@media print {
  .block { break-inside: avoid; margin-bottom: 18px; }
  .inline-warn, .tip { break-inside: avoid; }
  .fact, .form-card, .qs-card, .qs-steps li, .qs-box { break-inside: avoid; }
}
</style>
