<template>
  <div class="help-page">
    <header class="hp-hero">
      <span class="hp-kicker">第一次来 / 遇到问题，都从这里开始</span>
      <h1 class="hp-title">帮助与资源</h1>
      <p class="hp-sub">
        三步上手这个平台、遇到问题时该找谁、以及把实践成果投到哪些官方平台——
        都放在这一页，尽量让你不用到处问。
      </p>
    </header>

    <!-- 1. 新手四步 -->
    <section class="hp-block">
      <h2 class="hp-h2"><Compass :size="18" /> 第一次用？四步就能跑通</h2>
      <div class="hp-steps">
        <router-link v-for="(s, i) in steps" :key="s.title" :to="s.to" class="hp-step">
          <span class="hp-step-no">{{ String(i + 1).padStart(2, '0') }}</span>
          <span class="hp-step-main">
            <strong>{{ s.title }}</strong>
            <em>{{ s.desc }}</em>
          </span>
          <ArrowRight :size="16" class="hp-step-arrow" />
        </router-link>
      </div>
    </section>

    <!-- 1.5 考证/升学导航 -->
    <section class="hp-block">
      <router-link to="/cert" class="hp-cert">
        <span class="hp-cert-ico"><GraduationCap :size="20" /></span>
        <span class="hp-cert-main">
          <strong>考证 / 升学 / 就业官方网址大全</strong>
          <em>四六级、计算机等级、教资、考研、公考、财会金融、工程与医药类等，可分类、可搜索。</em>
        </span>
        <span class="hp-cert-go">去查找 <ArrowRight :size="15" /></span>
      </router-link>
    </section>

    <!-- 1.6 校园办事与经验查询 -->
    <section class="hp-block">
      <router-link to="/campus" class="hp-cert">
        <span class="hp-cert-ico"><School :size="20" /></span>
        <span class="hp-cert-main">
          <strong>校园办事与经验查询（内科大）</strong>
          <em>学生证补办、奖助学金、选课退课、入党、考研推免等官方流程与避坑提醒，可搜索、可看原文出处。</em>
        </span>
        <span class="hp-cert-go">去查询 <ArrowRight :size="15" /></span>
      </router-link>
    </section>

    <!-- 2. 遇到问题怎么办 -->
    <section class="hp-block">
      <h2 class="hp-h2"><LifeBuoy :size="18" /> 遇到问题？先看这里</h2>
      <div class="hp-probs">
        <details v-for="p in problems" :key="p.q" class="hp-prob">
          <summary>{{ p.q }}</summary>
          <p>{{ p.a }}</p>
          <router-link v-if="p.to" :to="p.to" class="hp-inline-link">{{ p.linkText || '去处理' }} →</router-link>
        </details>
      </div>
      <div class="hp-ask">
        <p>没找到答案，或有想法/建议？</p>
        <div class="hp-ask-btns">
          <router-link to="/forum" class="hp-btn ghost">去交流社区发帖问</router-link>
          <a :href="contactMailto('乡土青行·问题反馈与建议')" class="hp-btn">邮件反馈给管理员</a>
        </div>
      </div>
    </section>

    <!-- 3. 资源导航（外链） -->
    <section class="hp-block">
      <h2 class="hp-h2"><ExternalLink :size="18" /> 投稿与官方平台（外链，新标签打开）</h2>
      <p class="hp-note">
        下面是三下乡常用的官方与投稿入口。具体投稿要求、截止时间以各平台<b>当年通知</b>和<b>本校团委文件</b>为准，投之前先问清学校认定口径。
      </p>
      <div class="hp-links">
        <a
          v-for="r in resources"
          :key="r.url"
          :href="r.url"
          target="_blank"
          rel="noopener noreferrer"
          class="hp-link"
        >
          <div class="hp-link-head">
            <strong>{{ r.title }}</strong>
            <span class="hp-link-org">{{ r.org }}</span>
          </div>
          <p class="hp-link-desc">{{ r.desc }}</p>
          <p class="hp-link-tip"><Info :size="13" /> {{ r.tip }}</p>
          <span class="hp-link-go">打开 <ExternalLink :size="12" /></span>
        </a>
      </div>
    </section>

    <!-- 4. 联系与申诉 -->
    <section class="hp-block hp-contact">
      <h2 class="hp-h2"><Mail :size="18" /> 联系与申诉</h2>
      <p>
        内容被误判、账号异常、隐私或版权问题，都可以直接发邮件，附上页面链接/截图和时间，处理会更快。
      </p>
      <a :href="contactMailto('乡土青行联系与申诉')" class="hp-mail">{{ CONTACT_EMAIL }}</a>
      <p class="hp-fine">
        也欢迎先看看 <router-link to="/privacy">隐私政策</router-link> 与
        <router-link to="/agreement">用户协议</router-link>，很多「平台会不会乱用我的信息」的问题在里面。
      </p>
    </section>
  </div>
</template>

<script setup>
import { Compass, LifeBuoy, ExternalLink, ArrowRight, Info, Mail, GraduationCap, School } from 'lucide-vue-next'
import { CONTACT_EMAIL, contactMailto } from '../../config/site.js'

const steps = [
  { title: '完善资料 + 认证', desc: '填昵称和学校；有学校邮箱 30 秒认证，没有就交学生证', to: '/onboarding' },
  { title: '找队伍，或发一条需求', desc: '想加入就去组队大厅；村/校有需求就在「乡约」发布', to: '/teams' },
  { title: '看往届怎么做', desc: '实践档案看真实做法，新人专区与立项指南讲流程和踩坑', to: '/newcomer' },
  { title: '投稿归档 + 交流', desc: '把做完的整理成档案；有问题去交流社区，成果投到下方官方平台', to: '/practices/new' }
]

const problems = [
  { q: '登录链接 / 验证码收不到？', a: '先翻垃圾邮件箱；或改用「邮箱 + 密码」登录。仍收不到就换一个邮箱重试，并确认邮箱没写错。', to: '/login', linkText: '去登录' },
  { q: '认证一直没通过？', a: '有学校邮箱一般 30 秒完成；没有就用学生证人工核验，通常 1–2 个工作日。资料不全被打回时，按提示补全再提交。', to: '/verify', linkText: '去认证' },
  { q: '发帖 / 档案被驳回或看不到？', a: '社区先发后审、档案审核后展示。驳回会写原因，按原因改后重投；觉得判错可以邮件申诉（附页面链接）。', to: '/forum', linkText: '看社区规则' },
  { q: '建了队没人加入？', a: '把队伍链接分享到班群/学院群；补全队伍的简介、缺人标签和照片；再到交流社区发一条招募帖，比干等有效。', to: '/teams/new', linkText: '完善队伍' },
  { q: '村里/单位有需求，怎么发布？', a: '在「乡约」点「我要发需求」，需先登录并完成身份认证；联系方式会脱敏展示，明文不公开。', to: '/demands/new', linkText: '去发布需求' },
  { q: '图片裂了 / 页面打不开？', a: '先刷新一次、换个网络试试。仍异常请把页面地址、截图和时间发邮件给管理员，便于定位。' },
  { q: '想举报违规内容 / 保护隐私 / 注销账号？', a: '内容页有举报入口；联系方式默认脱敏；注销账号与数据导出在「我的 · 设置」里，也可邮件申请。', to: '/profile', linkText: '去我的' }
]

const resources = [
  { title: '三下乡 · 返家乡官网', org: '共青团中央 / 中国青年网', url: 'https://sxx.youth.cn/', desc: '官方通知、团队报备、评奖信息的权威入口。', tip: '团队一般要先在此完成报备，才能投稿和参与评选' },
  { title: '中青校园（投稿）', org: '共青团中央主管', url: 'https://app.cycnet.com.cn/sxx/public/login', desc: '「三下乡 / 返家乡」官方投稿主阵地，文字、组图、视频都收。', tip: '需先安装「中青校园」APP 完成实名认证；每队每月每栏目限 1 篇' },
  { title: '中国大学生在线', org: '教育部主办', url: 'https://dxs.moe.gov.cn/', desc: '实践育人成果投稿，适合带总结性、经验性的稿件。', tip: '需校级部门盖章的社会实践成果推荐表，从活动投稿入口上传' },
  { title: '中国志愿服务网', org: '民政部', url: 'https://chinavolunteer.mca.gov.cn/', desc: '实名注册后可记录志愿服务时长、打印志愿服务证明。', tip: '志愿时长与证明以学校/学院认定口径为准' },
  { title: '志愿中国 / 志愿汇', org: '共青团中央', url: 'https://www.zyz.org.cn/', desc: '青年志愿服务信息系统，「志愿汇」APP 打卡记录服务时长。', tip: '与其它平台时长一般不互通，别把多平台时长相加' },
  { title: '多彩大学生网', org: '大学生投稿平台', url: 'https://www.dcdxsw.com/', desc: '门槛较低、出稿较快的大学生投稿平台，适合作品快速传播。', tip: '审核相对宽松，权威性弱于官方平台，评奖认定以学校为准' }
]
</script>

<style scoped>
.help-page { max-width: 980px; margin: 0 auto; padding: 8px 0 40px; }
.hp-hero { padding: 26px 0 8px; }
.hp-kicker { font-size: 12.5px; letter-spacing: .12em; color: var(--c-red); font-weight: 700; }
.hp-title { font-family: var(--font-display); font-size: 30px; color: var(--ink-1); margin: 10px 0 12px; letter-spacing: .01em; }
.hp-sub { font-size: 15px; line-height: 1.8; color: var(--c-text-soft); max-width: 720px; margin: 0; }

.hp-block { margin-top: 30px; }
.hp-h2 { display: flex; align-items: center; gap: 8px; font-size: 18px; color: var(--ink-1); margin: 0 0 14px; }
.hp-h2 :deep(svg) { color: var(--c-red); }

.hp-steps { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.hp-step {
  display: flex; align-items: center; gap: 14px; padding: 16px 16px;
  background: var(--c-card, #fff); border: 1px solid var(--c-line); border-radius: var(--r-md);
  color: inherit; transition: box-shadow .16s ease, border-color .16s ease, transform .16s ease;
}
.hp-step:hover { border-color: var(--c-red); box-shadow: var(--shadow-sm); transform: translateY(-1px); }
.hp-step-no { font-family: var(--font-display); font-size: 20px; color: var(--c-red); min-width: 34px; }
.hp-step-main { display: flex; flex-direction: column; gap: 3px; flex: 1; }
.hp-step-main strong { font-size: 15px; color: var(--ink-1); }
.hp-step-main em { font-style: normal; font-size: 12.8px; color: var(--c-text-soft); line-height: 1.55; }
.hp-step-arrow { color: var(--c-text-mute); flex: none; }

.hp-cert {
  display: flex; align-items: center; gap: 14px; padding: 16px 18px;
  background: linear-gradient(135deg, var(--c-red-soft), var(--c-card, #fff));
  border: 1px solid var(--c-line); border-radius: var(--r-md); color: inherit; text-decoration: none;
  transition: box-shadow .16s ease, border-color .16s ease, transform .16s ease;
}
.hp-cert:hover { border-color: var(--c-red); box-shadow: var(--shadow-sm); transform: translateY(-1px); }
.hp-cert-ico {
  flex: none; width: 42px; height: 42px; border-radius: 11px; display: grid; place-items: center;
  background: var(--c-red); color: #fff;
}
.hp-cert-main { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
.hp-cert-main strong { font-size: 15px; color: var(--ink-1); }
.hp-cert-main em { font-style: normal; font-size: 12.8px; color: var(--c-text-soft); line-height: 1.55; }
.hp-cert-go { display: inline-flex; align-items: center; gap: 4px; flex: none; font-size: 13px; color: var(--c-red); font-weight: 600; }

.hp-probs { display: flex; flex-direction: column; gap: 8px; }
.hp-prob {
  background: var(--c-card, #fff); border: 1px solid var(--c-line); border-radius: var(--r-md);
  padding: 12px 16px;
}
.hp-prob summary { cursor: pointer; font-size: 14.5px; font-weight: 600; color: var(--ink-1); list-style: none; }
.hp-prob summary::-webkit-details-marker { display: none; }
.hp-prob summary::before { content: '＋'; color: var(--c-red); margin-right: 8px; font-weight: 700; }
.hp-prob[open] summary::before { content: '－'; }
.hp-prob p { margin: 10px 0 6px; font-size: 13.8px; line-height: 1.8; color: var(--c-text-soft); }
.hp-inline-link { font-size: 13px; color: var(--c-red); text-decoration: none; }
.hp-inline-link:hover { text-decoration: underline; }

.hp-ask { margin-top: 14px; padding: 16px; background: var(--c-red-soft); border-radius: var(--r-md); }
.hp-ask p { margin: 0 0 10px; font-size: 14px; color: var(--ink-1); }
.hp-ask-btns { display: flex; gap: 10px; flex-wrap: wrap; }
.hp-btn {
  display: inline-flex; align-items: center; padding: 9px 16px; border-radius: 9px; font-size: 13.8px;
  text-decoration: none; background: var(--c-red); color: #fff; border: 1px solid var(--c-red);
}
.hp-btn.ghost { background: transparent; color: var(--c-red); }
.hp-btn:hover { opacity: .92; }

.hp-note { font-size: 13px; line-height: 1.7; color: var(--c-text-soft); margin: 0 0 14px; }
.hp-links { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.hp-link {
  position: relative; display: block; padding: 16px; border-radius: var(--r-md);
  background: var(--c-card, #fff); border: 1px solid var(--c-line); color: inherit; text-decoration: none;
  transition: box-shadow .16s ease, border-color .16s ease, transform .16s ease;
}
.hp-link:hover { border-color: var(--c-red); box-shadow: var(--shadow-sm); transform: translateY(-1px); }
.hp-link-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.hp-link-head strong { font-size: 15px; color: var(--ink-1); }
.hp-link-org { font-size: 11.5px; color: var(--c-text-mute); }
.hp-link-desc { margin: 8px 0 6px; font-size: 13px; color: var(--c-text-soft); line-height: 1.65; }
.hp-link-tip { display: flex; gap: 5px; align-items: flex-start; margin: 0; font-size: 12px; color: #8A5F1B; line-height: 1.55; }
.hp-link-tip :deep(svg) { flex: none; margin-top: 2px; }
.hp-link-go { display: inline-flex; align-items: center; gap: 4px; margin-top: 10px; font-size: 12.5px; color: var(--c-red); }

.hp-contact p { font-size: 14px; line-height: 1.8; color: var(--c-text-soft); margin: 0 0 10px; }
.hp-mail { font-size: 16px; color: var(--c-red); text-decoration: none; font-weight: 600; }
.hp-mail:hover { text-decoration: underline; }
.hp-fine { margin-top: 12px !important; font-size: 12.5px !important; color: var(--c-text-mute) !important; }
.hp-fine a { color: var(--c-red); text-decoration: none; }

@media (max-width: 720px) {
  .hp-steps, .hp-links { grid-template-columns: 1fr; }
  .hp-title { font-size: 25px; }
  .hp-cert { flex-wrap: wrap; }
  .hp-cert-go { width: 100%; padding-left: 56px; }
}
</style>
