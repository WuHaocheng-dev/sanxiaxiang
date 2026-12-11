<script setup>
/**
 * 根级渲染兜底：子树任何组件渲染抛错，都不让整页白屏。
 * 错误照常送 reportError；用户看到的是「这块出错了」而不是空白。
 */
import { ref, onErrorCaptured } from 'vue'
import { RefreshCw, Home } from 'lucide-vue-next'
import { reportError } from '../../services/errorReporter.js'

const failed = ref(false)

onErrorCaptured((err, _inst, info) => {
  failed.value = true
  reportError(err, { extra: `render:${info}` })
  // 阻止继续向上冒泡：根级 app.config.errorHandler 只兜没人接的错，避免重复上报
  return false
})

function retry() {
  // chunk 404 最常见于发版后旧壳，整页刷新能拿到新 index 与 chunk
  location.reload()
}
</script>

<template>
  <div v-if="failed" class="error-boundary card" role="alert">
    <p class="eb-kicker">页面出了点问题</p>
    <h2 class="eb-title">这块内容没能显示出来</h2>
    <p class="eb-desc">错误已记录。可以先刷新重试；如果一直这样，回首页换个入口。</p>
    <div class="eb-actions">
      <button class="btn btn-primary" type="button" @click="retry">
        <RefreshCw :size="15" /> 刷新重试
      </button>
      <a class="btn" href="/"><Home :size="15" /> 回首页</a>
    </div>
  </div>
  <slot v-else />
</template>

<style scoped>
.error-boundary {
  max-width: 560px;
  margin: 48px auto;
  padding: 28px 26px;
  text-align: left;
}
.eb-kicker {
  margin: 0 0 8px;
  font-size: 12px;
  letter-spacing: 0.12em;
  color: var(--c-red);
}
.eb-title { margin: 0 0 8px; font-size: 22px; }
.eb-desc { margin: 0 0 20px; font-size: 14px; line-height: 1.7; color: var(--c-text-soft); }
.eb-actions { display: flex; flex-wrap: wrap; gap: 10px; }
</style>
