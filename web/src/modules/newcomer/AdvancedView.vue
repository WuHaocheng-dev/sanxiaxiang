<script setup>
/**
 * 老队伍反哺与进阶：给做过一次三下乡的人。
 *
 * 为什么单独一页：
 *   /newcomer 解决“第一次怎么参加”，这一页解决“做过一次之后，经验怎么变成
 *   后来者能用的东西”。两页用同一个顶部切换，避免老队伍被当成新人重新讲一遍。
 *
 * 口径：不承诺评奖/保研结果，不收费；“导师”需申请并通过审核后才展示。
 */
import {
  ArrowLeft, ArrowRight, BookOpen, FileText, FolderOpen, Users,
  UserRoundCheck, ShieldCheck, Check, Info, Sparkles
} from 'lucide-vue-next'

const actions = [
  {
    to: '/practices/new',
    icon: FileText,
    title: '提交 / 更新一条实践档案',
    desc: '把“做了什么、可复用产出、踩过的坑、可核验数据”写清楚，审核通过后署名展示。'
  },
  {
    to: '/resources',
    icon: FolderOpen,
    title: '把模板交到资料库',
    desc: '申报书（去隐私）、答辩 PPT、调研报告大纲、安全检查清单、推文模板，一次整理长期复用。'
  },
  {
    to: '/mentors/apply',
    icon: UserRoundCheck,
    title: '申请入驻“师者同行”',
    desc: '填写擅长方向与可答疑时间；审核通过后展示导师标识，不承诺结果、不收费。'
  },
  {
    to: '/forum',
    icon: Users,
    title: '在社区回答 1–3 个新手问题',
    desc: '立项、对接、安全、投稿——你踩过的坑，就是别人最需要的答案。'
  }
]

const parts = [
  ['背景 / 需求', '当地真实痛点是什么，别写空话。'],
  ['我们做了什么', '时间线 + 关键动作：谁负责、怎么做。'],
  ['可复用产出', '教案 / 课程表 / 问卷 / 访谈提纲 / 推文模板——别人能直接抄的。'],
  ['踩过的坑', '3–6 条，越具体越好，这是新手最想看的部分。'],
  ['可核验的数据', '服务人次、课时、问卷份数、报道收录、实践时长。'],
  ['图片', '3–5 张授权清晰照片；儿童正脸需监护人 / 学校同意，否则打码。'],
  ['报道链接', '中青校园、中国大学生在线、校媒等公开链接。']
]

const checklist = [
  { to: '/practices/new', text: '提交 / 更新一条结构化实践档案（含产出、踩坑、数据）' },
  { to: '/resources', text: '上传 1–2 个可复用模板（去隐私）' },
  { to: '/forum', text: '在社区回答 1–3 个新手问题' },
  { to: '/mentors/apply', text: '申请入驻师者同行，填写可答疑方向' },
  { to: '/demands', text: '看看有没有可对接的村校需求' },
  { to: '/teams/new', text: '复参时建队，把缺什么角色写清楚' }
]
</script>

<template>
  <div class="container page wide advanced">
    <nav class="track-switch" aria-label="内容版本">
      <router-link to="/newcomer">新手版</router-link>
      <router-link to="/newcomer/advanced" class="active">老队伍进阶</router-link>
    </nav>

    <header class="hero">
      <div class="hero-top">
        <span class="hero-badge">老队伍反哺</span>
        <span class="hero-kicker">做过一次三下乡 · 把经验交回平台</span>
      </div>
      <h1 class="hero-title">你的经验，是后来者最缺的东西</h1>
      <p class="hero-sub">
        你踩过的坑、可复用的教案和模板、对接过的村校关系，能让下一支队伍少走半年弯路；
        也会变成你简历、评奖和保研材料里可引用的真实案例。
      </p>
      <div class="hero-actions">
        <router-link to="/practices/new" class="btn-primary">
          提交 / 更新实践档案 <ArrowRight :size="15" />
        </router-link>
        <router-link to="/mentors/apply" class="btn-ghost">申请入驻师者同行</router-link>
      </div>
      <p class="hero-note">
        <Info :size="15" />
        <span>
          平台公益免费；“导师”是入驻标识，需申请并通过审核后展示，不承诺评奖、保研或对接结果。
          具体政策仍以学校 / 学院当年通知为准。
        </span>
      </p>
    </header>

    <section class="action-grid" aria-label="反哺入口">
      <router-link v-for="a in actions" :key="a.to" :to="a.to" class="action-card">
        <span class="ac-ic"><component :is="a.icon" :size="18" /></span>
        <span class="ac-main">
          <strong>{{ a.title }}</strong>
          <em>{{ a.desc }}</em>
        </span>
        <ArrowRight :size="15" class="ac-arrow" />
      </router-link>
    </section>

    <section class="block">
      <div class="block-head">
        <h2><BookOpen :size="19" />一条好档案，按这 7 段写</h2>
        <p>审核通过后展示并署名；联系方式会脱敏，不用担心隐私。</p>
      </div>
      <ol class="parts">
        <li v-for="(p, i) in parts" :key="p[0]">
          <span class="part-no">{{ String(i + 1).padStart(2, '0') }}</span>
          <span><b>{{ p[0] }}</b>：{{ p[1] }}</span>
        </li>
      </ol>
    </section>

    <section class="block">
      <div class="block-head">
        <h2><Check :size="19" />反哺清单（照着打勾）</h2>
        <p>不用一次做完，先从最有把握的一条开始。</p>
      </div>
      <ul class="checklist">
        <li v-for="c in checklist" :key="c.text">
          <Check :size="14" class="ck" />
          <span>{{ c.text }}</span>
          <router-link :to="c.to">去处理 <ArrowRight :size="12" /></router-link>
        </li>
      </ul>
    </section>

    <section class="block two-col">
      <div>
        <h2><Sparkles :size="18" />你能得到什么</h2>
        <ul class="plain">
          <li>署名展示与队伍主页曝光；</li>
          <li>审核通过后的“导师 / 贡献队伍”标识；</li>
          <li>优先获得模板库、需求对接与跨校人脉；</li>
          <li>志愿服务时长记录指引（志愿汇 / 中国志愿服务网，见 /help）。</li>
        </ul>
      </div>
      <div>
        <h2><ShieldCheck :size="18" />边界与合规</h2>
        <ul class="plain">
          <li>不收费、不承诺结果，不替代学校团委的正式通知；</li>
          <li>照片需授权；含未成年人正脸须监护人 / 学校同意，否则打码；</li>
          <li>联系方式、身份证、住址等隐私信息不上传；</li>
          <li>需要撤下内容，可联系平台邮箱处理。</li>
        </ul>
      </div>
    </section>

    <footer class="back-row">
      <router-link to="/newcomer"><ArrowLeft :size="14" />回到新手版</router-link>
      <router-link to="/help">遇到问题？看帮助与资源 <ArrowRight :size="13" /></router-link>
    </footer>
  </div>
</template>

<style scoped>
.page.wide { max-width: 880px; padding: 26px 16px 72px; }

.track-switch {
  display: inline-flex; gap: 3px; padding: 3px; margin-bottom: 16px;
  background: var(--c-fill, #F4EFE6); border: 1px solid var(--c-line); border-radius: 10px;
}
.track-switch a {
  padding: 7px 14px; border-radius: 7px; font-size: 13px; color: var(--c-text-soft);
  text-decoration: none; line-height: 1.4;
}
.track-switch a.active { background: var(--c-card, #fff); color: var(--c-red); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.06); }

.hero { margin-bottom: 18px; }
.hero-top { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-bottom: 10px; }
.hero-badge {
  display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px;
  background: var(--c-red-soft, #FBEAEA); color: var(--c-red); font-size: 11.5px; font-weight: 600;
}
.hero-kicker { font-size: 12px; color: var(--c-text-mute); letter-spacing: .06em; }
.hero-title { font-family: var(--font-serif, serif); font-size: 30px; line-height: 1.35; margin: 0 0 10px; color: var(--ink-1); }
.hero-sub { font-size: 15px; line-height: 1.8; color: var(--c-text-soft); margin: 0 0 16px; max-width: 720px; }
.hero-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.hero-actions .btn-primary, .hero-actions .btn-ghost { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
.hero-note {
  display: flex; gap: 7px; align-items: flex-start; margin: 0; padding: 10px 12px;
  background: #FBF6EA; border: 1px solid #EADFC4; border-radius: 9px;
  font-size: 12.5px; line-height: 1.7; color: #6F4E0E;
}
.hero-note svg { flex: none; margin-top: 2px; }

.action-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 18px 0 24px; }
.action-card {
  display: flex; align-items: flex-start; gap: 10px; padding: 14px; border-radius: var(--r-md, 12px);
  background: var(--c-card, #fff); border: 1px solid var(--c-line); text-decoration: none; color: inherit;
  transition: border-color .16s ease, box-shadow .16s ease, transform .16s ease;
}
.action-card:hover { border-color: var(--c-red); box-shadow: var(--shadow-sm, 0 4px 14px rgba(0,0,0,.06)); transform: translateY(-1px); }
.ac-ic {
  flex: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px;
  border-radius: 9px; background: var(--c-red-soft, #FBEAEA); color: var(--c-red);
}
.ac-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ac-main strong { font-size: 14px; color: var(--ink-1); line-height: 1.45; }
.ac-main em { font-style: normal; font-size: 12.5px; color: var(--c-text-soft); line-height: 1.65; }
.ac-arrow { flex: none; margin-left: auto; margin-top: 3px; color: var(--c-text-mute); }

.block { margin: 24px 0; }
.block-head h2, .two-col h2 { display: flex; align-items: center; gap: 7px; font-size: 19px; margin: 0 0 6px; color: var(--ink-1); }
.block-head p { margin: 0 0 12px; font-size: 13px; color: var(--c-text-mute); line-height: 1.65; }

.parts { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.parts li { display: flex; gap: 10px; padding: 11px 12px; background: var(--c-card, #fff); border: 1px solid var(--c-line); border-radius: 9px; font-size: 13.5px; line-height: 1.7; color: var(--c-text-soft); }
.part-no { flex: none; font-size: 11.5px; font-weight: 700; color: var(--c-red); padding-top: 2px; }
.parts b { color: var(--ink-1); }

.checklist { list-style: none; padding: 0; margin: 0; display: grid; gap: 2px; }
.checklist li { display: flex; align-items: center; gap: 8px; padding: 9px 10px; border-bottom: 1px dashed var(--c-line); font-size: 13.5px; color: var(--c-text-soft); }
.checklist li:last-child { border-bottom: 0; }
.ck { flex: none; color: var(--c-red); }
.checklist a { margin-left: auto; display: inline-flex; align-items: center; gap: 3px; color: var(--c-red); text-decoration: none; font-size: 12.5px; white-space: nowrap; }

.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; }
.plain { margin: 8px 0 0; padding-left: 18px; color: var(--c-text-soft); font-size: 13.5px; line-height: 1.85; }
.plain li { margin-bottom: 5px; }

.back-row { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--c-line); }
.back-row a { display: inline-flex; align-items: center; gap: 5px; color: var(--c-red); text-decoration: none; font-size: 13px; }

@media (max-width: 720px) {
  .hero-title { font-size: 25px; }
  .action-grid, .two-col { grid-template-columns: 1fr; }
  .back-row { flex-direction: column; }
}
</style>
