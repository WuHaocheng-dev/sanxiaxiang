<script setup>
/**
 * 404
 * ------------------------------------------------------------------
 * 原来这里写的是"模块建设中 · 该板块正在由并行开发团队搭建"。
 * 但用户看到它的场景几乎都是「链接打错了」或「内容被删了」，
 * 而不是"这里将来会有一个功能"——把 404 说成在建工程，
 * 既解释不了当前发生了什么，也帮不上用户一步。
 */
import { onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Compass } from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()
const tried = route.fullPath

onMounted(() => {
  document.title = '页面不存在 · 乡土青行'
  /* 软 404 缓解：SPA 兜底路由对所有未知路径都返回 200 + 本页。
     不主动声明 noindex 的话，爬虫可能把任意乱填路径当正常页面收进索引
     （站点里已经出现过外站指到 /xxx 的死链被收录的案例）。
     离开本页时移除，避免 SPA 前后导航残留影响正常页面收录。 */
  const meta = document.createElement('meta')
  meta.name = 'robots'
  meta.content = 'noindex'
  meta.dataset.sxNoindex = ''
  document.head.appendChild(meta)
})
onUnmounted(() => {
  document.head.querySelector('meta[data-sx-noindex]')?.remove()
})
</script>

<template>
  <div class="container page">
    <div class="card box">
      <div class="emoji" aria-hidden="true"><Compass :size="30" /></div>
      <h1>这个页面不存在</h1>
      <p class="desc">
        链接可能输错了，或者这条内容已被作者删除。
        <br />
        <code class="tried">{{ tried }}</code>
      </p>
      <div class="acts">
        <router-link to="/" class="btn">回首页</router-link>
        <button class="btn btn-ghost" @click="router.back()">回到上一页</button>
      </div>
      <nav class="quick" aria-label="常用入口">
        <router-link to="/practices">实践档案</router-link>
        <router-link to="/forum">交流社区</router-link>
        <router-link to="/teams">组队大厅</router-link>
        <router-link to="/gallery">成果展厅</router-link>
      </nav>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 48px; padding-bottom: 64px; max-width: 560px; margin: 0 auto; }
.box { text-align: center; padding: 32px 24px; }
.emoji {
  width: 56px;
  height: 56px;
  margin: 0 auto 14px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--c-bg);
  color: var(--c-text-soft);
}
h1 { font-size: 20px; margin: 0 0 8px; }
.desc { font-size: 14px; color: var(--c-text-soft); line-height: 1.8; margin: 0 0 18px; }
.tried {
  display: inline-block;
  margin-top: 6px;
  font-size: 12.5px;
  background: var(--c-bg);
  border-radius: 4px;
  padding: 2px 8px;
  word-break: break-all;
  max-width: 100%;
}
.acts { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.quick {
  display: flex;
  gap: 14px;
  justify-content: center;
  flex-wrap: wrap;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--c-line);
  font-size: 13.5px;
}
.quick a { color: var(--c-text-soft); }
.quick a:hover { color: var(--c-green); }
</style>
