<script setup>
/**
 * 未认证提示（两种形态）
 *
 * inline（默认）：表单顶部一条横幅，允许先把内容写好，但要明确告知发布前需认证。
 * block：整块替代表单，用于「建队」这类重动作——进去先讲清规则，比写完再被拦更体面。
 *
 * 为什么不直接跳转到 /verify：用户此刻的意图是"发帖/建队"，把他弹走会让草稿丢失。
 * 保留表单、只挡提交，是最不伤转化的一种做法。
 */
import { ShieldCheck, ArrowRight } from 'lucide-vue-next'

defineProps({
  block: { type: Boolean, default: false },
  /** 当前要做的动作，用在文案里：「认证后才能${action}」 */
  action: { type: String, default: '发布内容' },
  /** 待审状态：文案要换成"正在审核"，否则用户会反复提交 */
  pending: { type: Boolean, default: false }
})
</script>

<template>
  <div v-if="block" class="gate-card">
    <ShieldCheck :size="30" class="gate-ic" />
    <h2>{{ pending ? '认证正在审核中' : `认证后才能${action}` }}</h2>
    <p v-if="pending">
      材料已经收到，通常 1 个工作日内出结果。通过后就能直接{{ action }}，不用重新提交。
    </p>
    <p v-else>
      平台只面向在校大学生三下乡。用学校 + 学号（或学生证照片）核验一下身份，
      通过后就能{{ action }}，也让队友更放心。
    </p>
    <router-link to="/verify" class="gate-btn">
      {{ pending ? '查看审核进度' : '去认证' }}<ArrowRight :size="15" />
    </router-link>
  </div>

  <div v-else class="gate-bar" :class="{ pending }">
    <ShieldCheck :size="16" class="bar-ic" />
    <span>
      <template v-if="pending">认证审核中，通过后即可{{ action }}。</template>
      <template v-else>还需要校园认证才能{{ action }}，可以先写好内容。</template>
    </span>
    <router-link to="/verify" class="bar-link">去认证</router-link>
  </div>
</template>

<style scoped>
.gate-card {
  display: flex; flex-direction: column; align-items: center; text-align: center;
  background: var(--c-card); border: 1px solid var(--c-line);
  border-radius: 16px; padding: 36px 24px; gap: 8px;
}
.gate-ic { color: var(--c-red); }
.gate-card h2 { margin: 4px 0 0; font-size: 18px; }
.gate-card p {
  margin: 0; max-width: 420px; font-size: 13.5px; line-height: 1.75;
  color: var(--c-text-soft);
}
.gate-btn {
  display: inline-flex; align-items: center; gap: 6px; margin-top: 12px;
  background: var(--c-red); color: #fff; text-decoration: none;
  border-radius: 11px; padding: 11px 20px; font-size: 14px; font-weight: 600;
}

.gate-bar {
  display: flex; align-items: center; gap: 8px;
  background: var(--c-red-soft); color: var(--c-red);
  border-radius: 10px; padding: 10px 12px; margin-bottom: 12px;
  font-size: 12.5px; line-height: 1.5;
}
.gate-bar.pending { background: rgba(180, 130, 40, .1); color: #8A6212; }
.bar-ic { flex: none; }
.gate-bar span { flex: 1; }
.bar-link {
  flex: none; color: inherit; font-weight: 600;
  text-decoration: underline; text-underline-offset: 2px;
}
</style>
