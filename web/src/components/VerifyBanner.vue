<script setup>
/**
 * 认证 <-> 写操作的关系提示
 *
 * v1.7.0 之后「认证」不再是发帖 / 建队的门票，只是一枚信任加速器：
 *   - 未认证：能发，只是会先进待审队列（或带「未认证」角标）
 *   - 已认证：直接上线，带认证徽章
 * 因此这个组件从「门禁牌」改成了「邀请牌」——它不再让人以为自己被挡住了。
 *
 * 两种状态：
 *   needProfile=true → 资料都没填全，此刻该做的是补昵称/学校（不是认证）
 *   needProfile=false → 资料齐了，认证是可选加分项
 *
 * inline（默认）：表单顶部一条横幅；block：整块卡片，用于需要停下来解释的场景。
 */
import { ShieldCheck, ArrowRight, UserRound } from 'lucide-vue-next'

defineProps({
  block: { type: Boolean, default: false },
  /** 当前要做的动作，用在文案里：「认证后${action}会…」 */
  action: { type: String, default: '发布内容' },
  /** 待审状态：文案要换成"正在审核"，否则用户会反复提交 */
  pending: { type: Boolean, default: false },
  /** 资料没填全：此刻引导去补资料，而不是去认证 */
  needProfile: { type: Boolean, default: false }
})
</script>

<template>
  <div v-if="block" class="gate-card">
    <component :is="needProfile ? UserRound : ShieldCheck" :size="30" class="gate-ic" />
    <h2>{{ needProfile ? '把名字补上就能继续' : (pending ? '认证正在审核中' : `认证后${action}会更快`) }}</h2>
    <p v-if="needProfile">
      填个昵称和学校，{{ action }}立刻可用。这两项也决定队友怎么称呼你。
    </p>
    <p v-else-if="pending">
      材料已经收到，通常 1 个工作日内出结果。通过后你的名字旁会多一枚认证徽章。
    </p>
    <p v-else>
      现在就能{{ action }}，不用等认证。核验一下在校身份，名字旁会多一枚徽章 ——
      组队时更容易被队长选中，发招募也更有人信。
    </p>
    <router-link :to="needProfile ? '/onboarding' : '/verify'" class="gate-btn">
      {{ needProfile ? '去填资料' : (pending ? '查看审核进度' : '去认证') }}<ArrowRight :size="15" />
    </router-link>
  </div>

  <div v-else class="gate-bar" :class="{ pending, soft: !needProfile }">
    <component :is="needProfile ? UserRound : ShieldCheck" :size="16" class="bar-ic" />
    <span v-if="needProfile">填好昵称和学校就能{{ action }}。</span>
    <span v-else-if="pending">认证审核中，通过后名字旁会多一枚徽章。</span>
    <span v-else>现在就能{{ action }}。认证后名字旁多一枚徽章，队友更信你。</span>
    <router-link :to="needProfile ? '/onboarding' : '/verify'" class="bar-link">
      {{ needProfile ? '去填资料' : (pending ? '看进度' : '去认证') }}
    </router-link>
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
/* soft：只是「可以更快」的邀请，不是「你不许进」的红牌，所以用中性色 */
.gate-bar.soft { background: rgba(46, 107, 79, .08); color: var(--c-green, #2E6B4F); }
.bar-ic { flex: none; }
.gate-bar span { flex: 1; }
.bar-link {
  flex: none; color: inherit; font-weight: 600;
  text-decoration: underline; text-underline-offset: 2px;
}
</style>
