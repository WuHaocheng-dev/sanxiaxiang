<script setup>
/**
 * 立项指南：把红头文件拆成「这个月该做什么」。
 *
 * 设计取舍：
 *  - 不做成一篇长文让人从头读到尾，而是按「现在几月」把当前该做的事顶到最前；
 *  - 硬指标做成可勾选清单并存在本机，队长可以边做边划，不用反复翻通知；
 *  - 选题给的是「具体到能立项」的题型，不是「乡村振兴」这种正确但没法下手的词。
 */
import { ref, computed, onMounted } from 'vue'
import {
  CalendarRange, ListChecks, Lightbulb, AlertTriangle, Check, ChevronDown,
  FileText, ArrowRight
} from 'lucide-vue-next'

const LS_CHECKS = 'guide:checklist'

/* ---------------- 阶段 ---------------- */
const STAGES = [
  {
    key: 'pick',
    months: [3, 4],
    label: '3–4 月',
    title: '想清楚一件事：你们去解决什么问题',
    lead: '这一步决定了后面所有材料好不好写。',
    items: [
      '找 1 个具体到村、到学校、到产业的问题，不要写「乡村振兴」这种一句话能装下所有东西的题目',
      '翻往届优秀团队的题目，看他们是怎么把大方向缩成一个能做完的小切口',
      '问自己：七天后我们能留下什么？一份报告、一套课、一批影像，还是一个问题清单'
    ],
    warn: '最容易犯的错：先定「去哪个村」，再倒推做什么。顺序反了，申报书会写得很空。'
  },
  {
    key: 'team',
    months: [5],
    label: '5 月',
    title: '组队、找接收单位、写申报书',
    lead: '月底前把材料交到学院团委，这是硬截止。',
    items: [
      '队伍 5–10 人，跨专业更好：会写、会拍、会调研、会做表的人各一个',
      '确定 1 名指导教师，提前跟他确认时间与签字',
      '联系接收单位（村委、学校、合作社、乡镇），要到盖章的接收证明',
      '写申报书：问题、地点、日程、分工、成果、预算、安全预案，一页纸讲完'
    ],
    warn: '接收单位不是走过场。到了地方没人对接、没地方住，是每年最常见的翻车。'
  },
  {
    key: 'review',
    months: [6],
    label: '6 月',
    title: '评审答辩 + 官网报备',
    lead: '答辩只讲三件事：问题真不真、方案能不能落地、成果能不能量化。',
    items: [
      '做一页答辩提纲，别念申报书',
      '准备 3 分钟版本和 1 分钟版本，评委打断时用短的',
      '7 月 5 日前在「三下乡」官网或「中青校园」APP 完成团队信息录入',
      '买保险、做队旗横幅、开介绍信、开安全会'
    ],
    warn: '逾期没在系统里报备，等于没立项，学时也不算。这事每年都有人栽。'
  },
  {
    key: 'field',
    months: [7, 8],
    label: '7–8 月',
    title: '在村里：每天留 20 分钟整理素材',
    lead: '实践期的素材质量，直接决定 9 月能不能交出一份像样的东西。',
    items: [
      '当天照片当天导、当天命名：日期_地点_事件，别攒到最后靠回忆',
      '每晚记三行：今天见了谁、说了什么、明天要补什么',
      '访谈要录音（先征得同意），回来整理成文字，报告的数据才有出处',
      '集体照要拍到横幅和队旗，现场照要能看出在哪、在做什么'
    ],
    warn: '只拍照不记录，最后写报告时全是「我们深刻认识到」，一句数据都拿不出来。'
  },
  {
    key: 'close',
    months: [9, 10],
    label: '9 月',
    title: '结项：交材料、评优、转化',
    lead: '同一批材料可以同时投评优、挑战杯和大创，别只交一次就丢。',
    items: [
      '调研报告 1 篇：有数据、有访谈原话、有具体建议',
      '照片 5–10 张原图（单张 1M 以上，含集体照、现场照、特写照）',
      '公众号推文至少 1 篇；有条件争取县区级以上媒体报道',
      '向接收单位回赠一份可用的成果：课程表、调研建议、影像资料'
    ],
    warn: '照片被压缩到几百 K 是最常见的退回原因，交之前看一眼文件大小。'
  }
]

const nowMonth = new Date().getMonth() + 1
const currentStage = computed(() => STAGES.find((s) => s.months.includes(nowMonth)) || null)
const openStage = ref(currentStage.value?.key || STAGES[0].key)
const toggleStage = (k) => { openStage.value = openStage.value === k ? '' : k }

/* ---------------- 选题 ---------------- */
const TOPICS = [
  {
    name: '教育关爱',
    fit: '师范、外语、心理、体育',
    ideas: [
      '留守儿童暑期课业辅导 + 兴趣课（两周课程表 + 结课汇演）',
      '乡村小学科学实验包：10 个能就地取材的小实验 + 教师手册',
      '村小图书角改造：书目筛选、借阅制度、朗读课'
    ],
    tip: '别只上课。留下一套老师能接着用的东西，才是成果。'
  },
  {
    name: '产业助农',
    fit: '农学、经管、电商、设计',
    ideas: [
      '单一农产品全链路调研：种植—收购—分级—物流—售价，找出掉价的那一环',
      '合作社直播带货陪跑：搭账号、写脚本、拍 10 条短视频、教一次后台',
      '农产品包装与品牌视觉：一套能直接印刷的包装方案'
    ],
    tip: '数据要来自账本和收购单，不要来自百度。'
  },
  {
    name: '文化传承',
    fit: '中文、历史、设计、新闻、外语',
    ideas: [
      '非遗手艺人口述史 + 工艺影像存档（推光漆器、扎染、皮影、竹编）',
      '方言童谣 / 民歌采集，做成可扫码听的音频地图',
      '非遗双语短视频：给境外传播用，配英文字幕与工艺解说'
    ],
    tip: '影像要拍手部特写和完整工序，光拍成品没人看得懂难在哪。'
  },
  {
    name: '红色寻访',
    fit: '思政、马院、历史、新闻',
    ideas: [
      '长征沿线村落的口述史：找亲历者后代，录 5 位老人的讲述',
      '革命旧址的现状调查：保护状况、参观人群、讲解词问题',
      '把本地红色故事改编成 15 分钟情景剧，在村文化广场演一场'
    ],
    tip: '口述史必须留录音和授权书，否则不能公开引用。'
  },
  {
    name: '生态环保',
    fit: '环境、地理、生物、土木',
    ideas: [
      '一段河流的垃圾构成调查：分类称重、溯源、给村级治理建议',
      '农村生活污水去向追踪：从厨房到田头，画一张流程图',
      '垃圾分类落地实验：在一个自然村试两周，记录参与率变化'
    ],
    tip: '要有对照和前后数据，不然只是「我们捡了垃圾」。'
  },
  {
    name: '健康与普法',
    fit: '医学、护理、法学、社工',
    ideas: [
      '老年人反诈专场：本地真实案例改编成方言短剧，演 3 场',
      '留守老人慢病管理：测血压血糖、建健康档案、教一次用药',
      '儿童安全教育：防溺水、防性侵、交通安全，做成 4 节课'
    ],
    tip: '涉及未成年人和健康数据，必须做知情同意和隐私保护。'
  }
]
const openTopic = ref('')

/* ---------------- 申报书八问 ---------------- */
const PROPOSAL = [
  { q: '你们要解决的具体问题是什么？', a: '一句话，带数量和地点。例：「XX 村 43 名留守儿童暑期无人看管」，不是「关爱留守儿童」。' },
  { q: '为什么是这个地方？', a: '有接收单位、有真实需求、有熟人引路。写明联系人是谁、什么职务。' },
  { q: '你们凭什么能做？', a: '专业对口 + 已有准备。师范生讲课、医学院量血压、设计学院做包装。' },
  { q: '七天怎么排？', a: '按天写，别写「前期准备、中期实施、后期总结」。第一天到村对接、第二天入户……' },
  { q: '成果是什么？', a: '可交付、可验收：1 份报告、1 套课程、10 条视频、1 份包装方案。' },
  { q: '谁负责什么？', a: '队长、调研、宣传、后勤、安全员，一人一岗，写名字。' },
  { q: '出事了怎么办？', a: '安全预案：联络人电话、最近卫生院位置、极端天气处置、夜间禁出规定。' },
  { q: '钱花在哪？', a: '交通、食宿、物料、保险。按人均列，别写「其他」。' }
]

/* ---------------- 硬指标清单 ---------------- */
const CHECKLIST = [
  { g: '队伍', items: ['5–10 人，跨专业更好', '1 名指导教师（需签字）', '队长 + 安全员 + 宣传员分工到人'] },
  { g: '资质', items: ['接收单位盖章证明', '全体队员意外伤害保险', '安全承诺书（本人 + 家长知情）'] },
  { g: '系统', items: ['7 月 5 日前在三下乡官网 / 中青校园 APP 完成团队报备', '按学校要求提交立项申报书'] },
  { g: '成果', items: ['调研报告 / 总结报告 1 篇', '照片 5–10 张原图（单张 ≥1M，含集体照与特写）', '公众号推文 ≥1 篇', '县区级以上媒体报道（部分学校为资助团队硬指标）'] }
]

const checked = ref({})
onMounted(() => {
  try { checked.value = JSON.parse(localStorage.getItem(LS_CHECKS) || '{}') || {} } catch { checked.value = {} }
})
function toggleCheck(key) {
  checked.value = { ...checked.value, [key]: !checked.value[key] }
  try { localStorage.setItem(LS_CHECKS, JSON.stringify(checked.value)) } catch { /* 忽略 */ }
}
const totalItems = CHECKLIST.reduce((s, g) => s + g.items.length, 0)
const doneItems = computed(() => Object.values(checked.value).filter(Boolean).length)

/* ---------------- 常见坑 ---------------- */
const PITFALLS = [
  { t: '只拍照不记录', d: '回校写报告时全是形容词。每天记三行，比拍一百张照片有用。' },
  { t: '忘带横幅队旗', d: '集体照不合格是最高频的退回原因，出发前贴在行李清单上。' },
  { t: '照片被压到几百 K', d: '微信传图会自动压缩。用原图、用网盘、用数据线，别用聊天软件。' },
  { t: '报备逾期', d: '7 月 5 日前没在系统录入，等于没立项，学时也不认。' },
  { t: '到了没人对接', d: '出发前一周再确认一次接收人和住宿，别只靠微信上一句「好的」。' },
  { t: '成果只交一次', d: '同一批材料可同时投评优、挑战杯、大创，别交完就扔进硬盘。' }
]
</script>

<template>
  <div class="container page wide">
    <header class="hero">
      <p class="eyebrow">全国大学生暑期「三下乡」社会实践</p>
      <h1 class="hero-title">立项指南</h1>
      <p class="hero-sub">
        红头文件只告诉你「要交什么」，这一页告诉你「这个月做什么」。
      </p>
      <p class="hero-note">
        各校细则不同（团队人数、截止日期、材料要求），<b>最终以你所在学校团委的通知为准</b>。
      </p>
    </header>

    <!-- 当前该做什么 -->
    <section class="now-card" :class="{ 'has-now': !!currentStage }">
      <div class="now-head">
        <CalendarRange :size="18" class="now-ic" />
        <span class="now-label">现在 · {{ nowMonth }} 月</span>
      </div>
      <template v-if="currentStage">
        <h2 class="now-title">{{ currentStage.title }}</h2>
        <p class="now-lead">{{ currentStage.lead }}</p>
      </template>
      <template v-else>
        <h2 class="now-title">这个月不是旺季，但可以提前做两件事</h2>
        <p class="now-lead">看往届队伍的题目和报告，想清楚你们专业能解决什么问题。等到 3 月，选题会从容很多。</p>
      </template>
      <router-link to="/practices" class="now-link">
        看往届队伍的实践档案<ArrowRight :size="15" />
      </router-link>
    </section>

    <!-- 时间轴 -->
    <section class="block">
      <h2 class="block-title"><CalendarRange :size="18" />五个阶段，一条时间线</h2>
      <div class="timeline">
        <div
          v-for="s in STAGES"
          :key="s.key"
          class="stage"
          :class="{ open: openStage === s.key, cur: currentStage?.key === s.key }"
        >
          <button class="stage-head" @click="toggleStage(s.key)">
            <span class="stage-dot"><Check v-if="currentStage?.key === s.key" :size="11" :stroke-width="3" /></span>
            <span class="stage-main">
              <span class="stage-label">
                {{ s.label }}
                <em v-if="currentStage?.key === s.key" class="badge-cur">当前</em>
              </span>
              <span class="stage-title">{{ s.title }}</span>
            </span>
            <ChevronDown :size="18" class="stage-arrow" />
          </button>
          <div v-show="openStage === s.key" class="stage-body">
            <p class="stage-lead">{{ s.lead }}</p>
            <ul class="stage-list">
              <li v-for="(it, i) in s.items" :key="i">{{ it }}</li>
            </ul>
            <p class="stage-warn"><AlertTriangle :size="14" />{{ s.warn }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- 选题 -->
    <section class="block">
      <h2 class="block-title"><Lightbulb :size="18" />选题：六个方向，具体到能立项</h2>
      <p class="block-sub">点开看题型。题目是别人做过的类型，不是让你照抄——换成你们能去的村、能碰到的人。</p>
      <div class="topics">
        <div v-for="t in TOPICS" :key="t.name" class="topic" :class="{ open: openTopic === t.name }">
          <button class="topic-head" @click="openTopic = openTopic === t.name ? '' : t.name">
            <span class="topic-name">{{ t.name }}</span>
            <span class="topic-fit">{{ t.fit }}</span>
            <ChevronDown :size="16" class="topic-arrow" />
          </button>
          <div v-show="openTopic === t.name" class="topic-body">
            <ul>
              <li v-for="(idea, i) in t.ideas" :key="i">{{ idea }}</li>
            </ul>
            <p class="topic-tip">{{ t.tip }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- 申报书 -->
    <section class="block">
      <h2 class="block-title"><FileText :size="18" />申报书就回答这八个问题</h2>
      <ol class="proposal">
        <li v-for="(p, i) in PROPOSAL" :key="i">
          <b>{{ p.q }}</b>
          <span>{{ p.a }}</span>
        </li>
      </ol>
    </section>

    <!-- 清单 -->
    <section class="block">
      <h2 class="block-title"><ListChecks :size="18" />硬指标清单</h2>
      <p class="block-sub">
        勾选会存在本机，队长可以边做边划。
        <b>{{ doneItems }}/{{ totalItems }}</b>
      </p>
      <div class="ck-bar"><i :style="{ width: (doneItems / totalItems * 100) + '%' }"></i></div>
      <div class="check-groups">
        <div v-for="g in CHECKLIST" :key="g.g" class="check-group">
          <h3 class="cg-title">{{ g.g }}</h3>
          <label v-for="(it, i) in g.items" :key="i" class="check-row" :class="{ on: checked[g.g + i] }">
            <input type="checkbox" :checked="!!checked[g.g + i]" @change="toggleCheck(g.g + i)" />
            <span class="check-box"><Check :size="12" :stroke-width="3" /></span>
            <span class="check-text">{{ it }}</span>
          </label>
        </div>
      </div>
    </section>

    <!-- 常见坑 -->
    <section class="block">
      <h2 class="block-title"><AlertTriangle :size="18" />六个最容易翻车的地方</h2>
      <div class="pits">
        <div v-for="(p, i) in PITFALLS" :key="i" class="pit">
          <b>{{ p.t }}</b>
          <span>{{ p.d }}</span>
        </div>
      </div>
    </section>

    <!-- 收尾 -->
    <section class="cta">
      <h2>想清楚了，就去找队友</h2>
      <p>组队大厅里有正在招人的队伍；如果你已经有方向，建一支队，把链接发到班群。</p>
      <div class="cta-btns">
        <router-link to="/teams" class="btn-primary">去组队大厅</router-link>
        <router-link to="/teams/new" class="btn-ghost">创建队伍</router-link>
        <router-link to="/demands" class="btn-ghost">看真实需求</router-link>
      </div>
      <p class="cta-note">再次提醒：具体人数、截止日期、材料要求以本校团委文件为准。</p>
    </section>
  </div>
</template>

<style scoped>
.page.wide { max-width: 780px; padding: 26px 16px 72px; }

/* —— 头部 —— */
.hero { margin-bottom: 22px; }
.eyebrow {
  font-size: 12px; letter-spacing: .1em; color: var(--c-text-mute);
  margin: 0 0 8px; text-transform: uppercase;
}
.hero-title {
  font-family: var(--font-display, inherit); font-size: 30px; font-weight: 600;
  letter-spacing: .02em; margin: 0 0 10px; color: var(--c-text);
}
.hero-sub { font-size: 15px; line-height: 1.75; color: var(--c-text-soft); margin: 0 0 10px; }
.hero-note {
  font-size: 12.5px; line-height: 1.7; color: var(--c-text-mute);
  margin: 0; padding-left: 10px; border-left: 2px solid var(--c-line);
}
.hero-note b { color: var(--c-text-soft); }

/* —— 现在该做什么 —— */
.now-card {
  background: linear-gradient(160deg, rgba(200, 16, 46, .055), rgba(180, 130, 40, .06));
  border: 1px solid var(--c-line); border-radius: 16px;
  padding: 18px 18px 16px; margin-bottom: 26px;
}
.now-head { display: flex; align-items: center; gap: 7px; margin-bottom: 8px; }
.now-ic { color: var(--c-red); }
.now-label { font-size: 12px; color: var(--c-text-soft); letter-spacing: .04em; }
.now-title {
  font-family: var(--font-display, inherit); font-size: 20px; font-weight: 600;
  margin: 0 0 6px; line-height: 1.45;
}
.now-lead { font-size: 13.5px; line-height: 1.75; color: var(--c-text-soft); margin: 0 0 12px; }
.now-link {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 13.5px; color: var(--c-red); font-weight: 600;
}

/* —— 通用块 —— */
.block { margin-bottom: 32px; }
.block-title {
  display: flex; align-items: center; gap: 7px;
  font-family: var(--font-display, inherit); font-size: 18px; font-weight: 600;
  margin: 0 0 8px;
}
.block-title svg { color: var(--c-red); }
.block-sub { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0 0 14px; }
.block-sub b { color: var(--c-text); }

/* —— 时间轴 —— */
.timeline { display: flex; flex-direction: column; gap: 2px; }
.stage { border-bottom: 1px solid var(--c-line); position: relative; }
.stage:last-child { border-bottom: 0; }
/* 竖向导轨：把五个阶段连成一条线，否则只是五个孤立的圆圈。
   向下延伸 14px（等于下一段的上内边距），确保接上下一颗圆点而不是断在半空。 */
.stage:not(:last-child)::before {
  content: ''; position: absolute; left: 12.75px; top: 37px; bottom: -14px;
  width: 1px; background: var(--c-line);
}
.stage-head {
  display: flex; align-items: center; gap: 12px; width: 100%;
  padding: 14px 2px; background: none; border: 0; cursor: pointer; text-align: left;
}
.stage-dot {
  width: 22px; height: 22px; flex: none; border-radius: 50%;
  border: 1.5px solid rgba(145, 138, 126, .45); background: var(--c-card);
  display: grid; place-items: center; color: #fff;
  position: relative; z-index: 1;
}
.stage.cur .stage-dot { background: var(--c-red); border-color: var(--c-red); }
.stage-main { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.stage-label {
  font-size: 12px; color: var(--c-text-mute); display: inline-flex; align-items: center; gap: 6px;
}
.badge-cur {
  font-style: normal; font-size: 11.5px; color: var(--c-red);
  background: var(--c-red-soft); border-radius: 4px; padding: 0 5px;
}
.stage-title { font-size: 14.5px; font-weight: 600; color: var(--c-text); line-height: 1.5; }
.stage-arrow { flex: none; color: var(--c-text-mute); transition: transform .2s; }
.stage.open .stage-arrow { transform: rotate(180deg); }
.stage-body { padding: 0 2px 16px 34px; }
.stage-lead { font-size: 13px; color: var(--c-text-soft); margin: 0 0 10px; line-height: 1.7; }
.stage-list { margin: 0 0 10px; padding-left: 16px; display: flex; flex-direction: column; gap: 7px; }
.stage-list li { font-size: 13.5px; line-height: 1.75; color: var(--c-text); }
.stage-warn {
  display: flex; gap: 6px; align-items: flex-start;
  font-size: 12.5px; line-height: 1.7; color: #8A6212;
  background: rgba(180, 130, 40, .09); border-radius: 8px; padding: 9px 11px; margin: 0;
}
.stage-warn svg { flex: none; margin-top: 2px; }

/* —— 选题 —— */
.topics { display: flex; flex-direction: column; gap: 8px; }
.topic { border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-card); overflow: hidden; }
.topic-head {
  display: flex; align-items: center; gap: 10px; width: 100%;
  padding: 13px 15px; background: none; border: 0; cursor: pointer; text-align: left;
}
.topic-name { font-size: 14.5px; font-weight: 600; color: var(--c-text); flex: none; }
.topic-fit { font-size: 12px; color: var(--c-text-mute); flex: 1; }
.topic-arrow { flex: none; color: var(--c-text-mute); transition: transform .2s; }
.topic.open .topic-arrow { transform: rotate(180deg); }
.topic-body { padding: 0 15px 14px; }
.topic-body ul { margin: 0 0 10px; padding-left: 16px; display: flex; flex-direction: column; gap: 6px; }
.topic-body li { font-size: 13.5px; line-height: 1.7; }
.topic-tip {
  font-size: 12.5px; line-height: 1.7; color: var(--c-green);
  background: rgba(46, 107, 79, .07); border-radius: 8px; padding: 8px 11px; margin: 0;
}

/* —— 申报书 —— */
.proposal { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 12px; }
.proposal li { font-size: 13.5px; line-height: 1.75; }
.proposal b { display: block; color: var(--c-text); margin-bottom: 2px; }
.proposal span { color: var(--c-text-soft); }

/* —— 清单 —— */
.check-groups { display: flex; flex-direction: column; gap: 16px; }
.ck-bar {
  height: 3px; border-radius: 2px; background: var(--c-line-soft, var(--c-line));
  overflow: hidden; margin: -6px 0 16px;
}
.ck-bar i {
  display: block; height: 100%; background: var(--c-green);
  border-radius: 2px; transition: width .25s ease;
}
.cg-title {
  font-size: 12px; font-weight: 600; color: var(--c-text-mute);
  letter-spacing: .08em; margin: 0 0 7px 2px;
}
.check-row {
  display: flex; align-items: flex-start; gap: 9px; padding: 8px 10px;
  border-radius: 9px; cursor: pointer; transition: background .15s;
  position: relative;
}
.check-row:hover { background: rgba(0, 0, 0, .025); }
.check-row input { position: absolute; opacity: 0; width: 0; height: 0; }
.check-row:has(input:focus-visible) { outline: 2px solid var(--c-green); outline-offset: 2px; }
.check-box {
  width: 18px; height: 18px; flex: none; border-radius: 5px;
  /* 纸本底色下 1.5px 浅线几乎看不见，用中灰才认得出这是个框 */
  border: 1.5px solid rgba(145, 138, 126, .62); background: var(--c-card);
  display: grid; place-items: center; color: transparent; margin-top: 1px;
  transition: all .15s;
}
.check-row.on .check-box { background: var(--c-green); border-color: var(--c-green); color: #fff; }
.check-text { font-size: 13.5px; line-height: 1.65; color: var(--c-text); }
.check-row.on .check-text { color: var(--c-text-mute); text-decoration: line-through; text-decoration-color: var(--c-line); }

/* —— 坑 —— */
.pits { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.pit {
  border: 1px solid var(--c-line); border-radius: 11px; padding: 12px 14px;
  background: var(--c-card);
}
.pit b { display: block; font-size: 13.5px; color: var(--c-red); margin-bottom: 4px; }
.pit span { font-size: 12.5px; line-height: 1.7; color: var(--c-text-soft); }

/* —— 收尾 —— */
.cta {
  margin-top: 8px; padding: 24px 20px; border-radius: 16px;
  background: linear-gradient(160deg, rgba(200, 16, 46, .06), rgba(180, 130, 40, .05));
  border: 1px solid var(--c-line); text-align: center;
}
.cta h2 { font-family: var(--font-display, inherit); font-size: 19px; margin: 0 0 6px; }
.cta p { font-size: 13.5px; line-height: 1.75; color: var(--c-text-soft); margin: 0 0 14px; }
.cta-btns { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.btn-primary, .btn-ghost {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 42px; padding: 0 18px; border-radius: 11px;
  font-size: 14px; font-weight: 600; text-decoration: none;
}
.btn-primary { background: var(--c-red); color: #fff; }
.btn-ghost { background: var(--c-card); color: var(--c-text); border: 1px solid var(--c-line); }
.cta-note { font-size: 12px; color: var(--c-text-mute); margin: 14px 0 0; }

@media (max-width: 560px) {
  .hero-title { font-size: 26px; }
  .pits { grid-template-columns: 1fr; }
}
</style>
