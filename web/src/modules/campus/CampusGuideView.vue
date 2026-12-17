<template>
  <div class="cg-page">
    <header class="cg-hero">
      <span class="cg-kicker">内蒙古科技大学 · 校园办事与经验</span>
      <h1 class="cg-title">校园经验查询</h1>
      <p class="cg-sub">
        把学生证补办、奖助学金、选课退课、入党、考研推免等常见事项的
        <b>官方流程与避坑提醒</b>整理成可搜索的词条。每条都附官方来源，
        具体时间、条件与材料以学校最新通知和官网原文为准。
      </p>

      <div class="cg-search">
        <Search :size="17" class="cg-search-ico" />
        <input
          v-model="keyword"
          type="search"
          class="cg-search-input"
          placeholder="搜事项或关键词，如“学生证”“奖学金”“选课”“推免”"
          aria-label="搜索校园办事词条"
        />
        <button v-if="keyword" class="cg-search-clear" @click="keyword = ''" aria-label="清空搜索">
          <X :size="15" />
        </button>
      </div>

      <div class="cg-chips" role="tablist" aria-label="按类别筛选">
        <button
          v-for="c in categories"
          :key="c.id"
          class="cg-chip"
          :class="{ on: activeCat === c.id }"
          @click="activeCat = c.id"
        >
          {{ c.label }}
          <span class="cg-chip-n">{{ countOf(c.id) }}</span>
        </button>
      </div>
    </header>

    <p class="cg-count">
      共 <b>{{ filtered.length }}</b> 条
      <template v-if="keyword">，已按“{{ keyword }}”筛选</template>
    </p>

    <div v-if="filtered.length" class="cg-list">
      <article v-for="d in filtered" :key="d.slug" class="cg-card">
        <div class="cg-card-head">
          <span class="cg-cat">{{ categoryLabel(d.category) }}</span>
          <h2 class="cg-title-line">{{ d.title }}</h2>
        </div>

        <p class="cg-summary">{{ d.summary }}</p>

        <div v-if="d.tags && d.tags.length" class="cg-tags">
          <span v-for="t in d.tags" :key="t" class="cg-tag">#{{ t }}</span>
        </div>

        <div v-if="isOpen(d.slug)" class="cg-body">
          <p v-for="(line, i) in bodyLines(d.content)" :key="i" class="cg-body-line">
            <template v-for="(seg, j) in linkParts(line)" :key="j">
              <a
                v-if="seg.t === 'url'"
                :href="seg.v"
                target="_blank"
                rel="noopener noreferrer"
                class="cg-inline-link"
              >{{ seg.v }}</a>
              <template v-else>{{ seg.v }}</template>
            </template>
          </p>
        </div>

        <div class="cg-foot">
          <button class="cg-toggle" @click="toggle(d.slug)" :aria-expanded="isOpen(d.slug)">
            {{ isOpen(d.slug) ? '收起全文' : '展开全文' }}
            <ChevronUp v-if="isOpen(d.slug)" :size="14" />
            <ChevronDown v-else :size="14" />
          </button>
          <a
            v-if="d.source_url"
            :href="d.source_url"
            target="_blank"
            rel="noopener noreferrer"
            class="cg-source"
          >
            <ExternalLink :size="13" />
            官方来源
          </a>
        </div>
      </article>
    </div>

    <div v-else class="cg-empty">
      <SearchX :size="30" />
      <p>没有找到匹配的词条</p>
      <em>换个关键词试试，或清空筛选查看全部。</em>
      <button class="cg-reset" @click="reset">清空搜索与分类</button>
    </div>

    <section class="cg-note">
      <Info :size="16" />
      <div>
        <strong>信息以官方最新通知为准</strong>
        <p>
          词条整理自学校教务处、学工部、各学院等公开页面，可能随政策调整而变化；
          涉及缴费、盖章、提交材料等操作，请以对应部门当年通知和系统提示为准。
          若发现链接失效或内容需要更新，可在「帮助与资源」页反馈。
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { Search, X, ExternalLink, Info, SearchX, ChevronDown, ChevronUp } from 'lucide-vue-next'
import { CAMPUS_CATEGORIES, CAMPUS_DOCS, categoryLabel } from '../../data/campusGuide.js'

const categories = CAMPUS_CATEGORIES
const keyword = ref('')
const activeCat = ref('all')
const openSlugs = ref(new Set())

function countOf(catId) {
  if (catId === 'all') return CAMPUS_DOCS.length
  return CAMPUS_DOCS.filter((d) => d.category === catId).length
}

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return CAMPUS_DOCS.filter((d) => {
    if (activeCat.value !== 'all' && d.category !== activeCat.value) return false
    if (!kw) return true
    const hay = [
      d.title,
      d.summary,
      d.content,
      d.category,
      categoryLabel(d.category),
      ...(d.aliases || []),
      ...(d.tags || [])
    ].join(' ').toLowerCase()
    return hay.includes(kw)
  })
})

function isOpen(slug) {
  return openSlugs.value.has(slug)
}

function toggle(slug) {
  const next = new Set(openSlugs.value)
  if (next.has(slug)) next.delete(slug)
  else next.add(slug)
  openSlugs.value = next
}

function reset() {
  keyword.value = ''
  activeCat.value = 'all'
}

// 按空行/换行拆段，保留段内换行由 CSS white-space 处理
function bodyLines(content) {
  return String(content || '')
    .split(/\n{1,}/)
    .map((s) => s.trim())
    .filter(Boolean)
}

// 把正文中的 URL 拆成可点击片段（不使用 v-html，避免注入风险）
const URL_RE = /(https?:\/\/[^\s，。；、）\]]+)/g
function linkParts(text) {
  const parts = []
  let last = 0
  let m
  URL_RE.lastIndex = 0
  while ((m = URL_RE.exec(text)) !== null) {
    if (m.index > last) parts.push({ t: 'text', v: text.slice(last, m.index) })
    parts.push({ t: 'url', v: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ t: 'text', v: text.slice(last) })
  return parts
}
</script>

<style scoped>
.cg-page { max-width: 880px; margin: 0 auto; padding: 8px 0 48px; }
.cg-hero { padding: 26px 0 6px; }
.cg-kicker { font-size: 12.5px; letter-spacing: .12em; color: var(--c-red); font-weight: 700; }
.cg-title { font-family: var(--font-display); font-size: 30px; color: var(--ink-1); margin: 10px 0 12px; }
.cg-sub { font-size: 14.5px; line-height: 1.85; color: var(--c-text-soft); max-width: 760px; margin: 0; }
.cg-sub b { color: var(--ink-1); }

.cg-search {
  position: relative; display: flex; align-items: center; margin: 20px 0 14px;
  background: var(--c-card, #fff); border: 1px solid var(--c-line); border-radius: 12px;
  padding: 0 14px; transition: border-color .16s ease, box-shadow .16s ease;
}
.cg-search:focus-within { border-color: var(--c-red); box-shadow: var(--shadow-sm); }
.cg-search-ico { color: var(--c-text-mute); flex: none; }
.cg-search-input {
  flex: 1; min-width: 0; border: 0; outline: none; background: transparent;
  font-size: 14.5px; padding: 13px 10px; color: var(--ink-1);
}
.cg-search-input::placeholder { color: var(--c-text-mute); }
.cg-search-clear {
  display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; border: 0; border-radius: 50%; cursor: pointer;
  background: var(--c-fill); color: var(--c-text-soft); flex: none;
}
.cg-search-clear:hover { background: var(--c-line); }

.cg-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.cg-chip {
  display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
  border: 1px solid var(--c-line); background: var(--c-card, #fff); color: var(--c-text-soft);
  border-radius: 999px; padding: 7px 14px; font-size: 13px; transition: all .15s ease;
}
.cg-chip:hover { border-color: var(--c-red); color: var(--c-red); }
.cg-chip.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.cg-chip-n { font-size: 11.5px; opacity: .75; }

.cg-count { font-size: 13px; color: var(--c-text-mute); margin: 20px 2px 12px; }
.cg-count b { color: var(--c-red); }

.cg-list { display: flex; flex-direction: column; gap: 12px; }
.cg-card {
  padding: 16px 18px 14px; border-radius: var(--r-md);
  background: var(--c-card, #fff); border: 1px solid var(--c-line);
  transition: box-shadow .16s ease, border-color .16s ease;
}
.cg-card:hover { border-color: var(--c-red); box-shadow: var(--shadow-sm); }
.cg-card-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.cg-cat {
  flex: none; font-size: 11.5px; font-weight: 700; color: var(--c-red);
  background: var(--c-red-soft); border-radius: 6px; padding: 2px 8px; transform: translateY(-1px);
}
.cg-title-line { font-size: 16px; color: var(--ink-1); line-height: 1.5; margin: 0; flex: 1; min-width: 0; }
.cg-summary { margin: 10px 0 0; font-size: 13.5px; line-height: 1.75; color: var(--c-text-soft); }
.cg-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.cg-tag { font-size: 12px; color: var(--c-text-mute); }
.cg-body {
  margin-top: 12px; padding: 12px 14px; border-radius: 10px;
  background: var(--c-fill); border: 1px solid var(--c-line);
}
.cg-body-line {
  margin: 0 0 8px; font-size: 13.5px; line-height: 1.8; color: var(--ink-2);
  white-space: pre-line; word-break: break-word;
}
.cg-body-line:last-child { margin-bottom: 0; }
.cg-inline-link { color: var(--c-red); text-decoration: underline; text-underline-offset: 2px; }

.cg-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; }
.cg-toggle {
  display: inline-flex; align-items: center; gap: 4px; border: 0; background: none;
  color: var(--c-red); font-size: 13px; cursor: pointer; padding: 4px 0;
}
.cg-toggle:hover { text-decoration: underline; text-underline-offset: 3px; }
.cg-source {
  display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px;
  color: var(--c-text-soft); text-decoration: none;
}
.cg-source:hover { color: var(--c-red); }

.cg-empty {
  text-align: center; padding: 56px 20px; border: 1px dashed var(--c-line); border-radius: var(--r-md);
  color: var(--c-text-mute); background: var(--c-card, #fff);
}
.cg-empty svg { margin-bottom: 10px; color: var(--c-line); }
.cg-empty p { margin: 0 0 6px; font-size: 15px; color: var(--ink-1); font-weight: 600; }
.cg-empty em { font-style: normal; font-size: 13px; }
.cg-reset {
  margin-top: 16px; border: 1px solid var(--c-red); background: transparent; color: var(--c-red);
  border-radius: 9px; padding: 8px 18px; font-size: 13.5px; cursor: pointer;
}
.cg-reset:hover { background: var(--c-red-soft); }

.cg-note {
  display: flex; gap: 12px; margin-top: 26px; padding: 16px 18px;
  background: var(--c-red-soft); border-radius: var(--r-md);
}
.cg-note > svg { flex: none; color: var(--c-red); margin-top: 2px; }
.cg-note strong { font-size: 14px; color: var(--ink-1); }
.cg-note p { margin: 6px 0 0; font-size: 13px; line-height: 1.75; color: var(--c-text-soft); }

@media (max-width: 720px) {
  .cg-title { font-size: 24px; }
  .cg-chips { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; -webkit-overflow-scrolling: touch; }
  .cg-chip { white-space: nowrap; }
  .cg-foot { flex-wrap: wrap; }
}
</style>
