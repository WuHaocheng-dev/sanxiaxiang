<script setup>
/**
 * 认证 <-> 写操作的关系提示
 *
 * 这里有两种完全不同的语气，别混：
 *   required=false（发帖）：认证是**加分项**，不认证也能发，只是带「未认证」角标。
 *     → 用绿色的「邀请牌」，别让人以为自己被挡住了（v1.7.0 的教训）。
 *   required=true（建队 / 发需求）：认证是**硬门槛**，代表学校对外，必须先把学生身份证掉。
 *     → 用红牌，并且要说清「多久能好」（邮箱 30 秒，学生证 1 个工作日），
 *       否则用户以为是死路，直接走掉。
 *
 * 三种状态：
 *   needProfile=true → 资料都没填全，此刻该做的是补昵称/学校（不是认证）
 *   required=true    → 这个动作必须认证
 *   否则             → 认证是可选加分项
 *
 * inline（默认）：表单顶部一条横幅；block：整块卡片，用于需要停下来解释的场景。
 */
import { ShieldCheck, ArrowRight, UserRound } from 'lucide-vue-next'
import { computed } from 'vue'
import { useRoute } from 'vue-router'

defineProps({
  block: { type: Boolean, default: false },
  /** 当前要做的动作，用在文案里：「认证后${action}会…」 */
  action: { type: String, default: '发布内容' },
  /** 待审状态：文案要换成"正在审核"，否则用户会反复提交 */
  pending: { type: Boolean, default: false },
  /** 资料没填全：此刻引导去补资料，而不是去认证 */
  needProfile: { type: Boolean, default: false },
  /** 硬门槛：不认证就不能做这个动作，文案要给"多久能好"，别让人以为没戏 */
  required: { type: Boolean, default: false }
})

/* 带上回跳地址：用户是从建队/发需求页被拦下来的，办完事必须自己走回去。
   不带的话，认证完落在一个陌生页面，人就得重新找一遍入口。 */
const route = useRoute()
const backTo = computed(() => {
  const p = route.path
  return p && p !== '/verify' && p !== '/onboarding' ? p : ''
})
const verifyTo = computed(() => (backTo.value ? `/verify?redirect=${encodeURIComponent(backTo.value)}` : '/verify'))
const onboardingTo = computed(() => (backTo.value ? `/onboarding?redirect=${encodeURIComponent(backTo.value)}` : '/onboarding'))
</script>

<template>
  <div v-if="block" class="gate-card">
    <component :is="needProfile ? UserRound : ShieldCheck" :size="30" class="gate-ic" />
    <h2>
      <template v-if="needProfile && required">先补上名字，再完成认证</template>
      <template v-else-if="needProfile">把名字补上就能继续</template>
      <template v-else-if="pending">认证正在审核中</template>
      <template v-else-if="required">{{ action }}需要先完成认证</template>
      <template v-else>认证后{{ action }}会更快</template>
    </h2>
    <p v-if="needProfile && required">
      {{ action }}要求先认证，而认证前得有昵称和学校。先把这两项填了 —— 填完就能去认证，
      有学校邮箱的话 30 秒通过。
    </p>
    <p v-else-if="needProfile">
      填个昵称和学校，{{ action }}立刻可用。这两项也决定队友怎么称呼你。
    </p>
    <p v-else-if="pending">
      材料已经收到，通常 1 个工作日内出结果。通过后你的名字旁会多一枚认证徽章。
    </p>
    <p v-else-if="required">
      用意是让「代表学校对外」的动作有据可查：队伍挂着校名去招募、去约村委，得先证明你是这个学校的学生。
      <br />
      有学校邮箱的话 30 秒就能通过；没有的话交一张学生证，1 个工作日内出结果。
    </p>
    <p v-else>
      现在就能{{ action }}，不用等认证。核验一下在校身份，名字旁会多一枚徽章 ——
      组队时更容易被队长选中，发招募也更有人信。
    </p>
    <router-link :to="needProfile ? onboardingTo : verifyTo" class="gate-btn">
      {{ needProfile ? '去填资料' : (pending ? '查看审核进度' : (required ? '去认证，很快' : '去认证')) }}<ArrowRight :size="15" />
    </router-link>
  </div>

  <div v-else class="gate-bar" :class="{ pending, soft: !needProfile && !required }">
    <component :is="needProfile ? UserRound : ShieldCheck" :size="16" class="bar-ic" />
    <span v-if="needProfile && required">先补昵称和学校，再去认证；{{ action }}要求先认证。</span>
    <span v-else-if="needProfile">填好昵称和学校就能{{ action }}。</span>
    <span v-else-if="pending">认证审核中，通过后名字旁会多一枚徽章。</span>
    <span v-else-if="required">{{ action }}需要先认证：有学校邮箱 30 秒，没有就交学生证。</span>
    <span v-else>现在就能{{ action }}。认证后名字旁多一枚徽章，队友更信你。</span>
    <router-link :to="needProfile ? onboardingTo : verifyTo" class="bar-link">
      {{ needProfile ? '去填资料' : (pending ? '看进度' : (required ? '去认证' : '去认证')) }}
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
