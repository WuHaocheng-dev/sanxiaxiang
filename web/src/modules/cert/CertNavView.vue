<template>
  <div class="cert-page">
    <header class="ct-hero">
      <span class="ct-kicker">考证 · 升学 · 就业，官方入口一站查</span>
      <h1 class="ct-title">大学生考证与升学导航</h1>
      <p class="ct-sub">
        把四六级、计算机等级、教资、考研、公考、财会金融、工程与医药类等常用考试的
        <b>官方网站</b>整理到一起，按类别筛选或直接搜索。所有链接均为官方域名，
        报名时间、报考条件以官网当年公告和本校通知为准。
      </p>

      <div class="ct-search">
        <Search :size="17" class="ct-search-ico" />
        <input
          v-model="keyword"
          type="search"
          class="ct-search-input"
          placeholder="搜考试名称、机构或关键词，如“二级”“CPA”“考研”"
          aria-label="搜索考证入口"
        />
        <button v-if="keyword" class="ct-search-clear" @click="keyword = ''" aria-label="清空搜索">
          <X :size="15" />
        </button>
      </div>

      <div class="ct-chips" role="tablist" aria-label="按类别筛选">
        <button
          v-for="c in categories"
          :key="c.id"
          class="ct-chip"
          :class="{ on: activeCat === c.id }"
          @click="activeCat = c.id"
        >
          {{ c.label }}
          <span class="ct-chip-n">{{ countOf(c.id) }}</span>
        </button>
      </div>
    </header>

    <p class="ct-count">
      共 <b>{{ filtered.length }}</b> 个官方入口
      <template v-if="keyword">，已按“{{ keyword }}”筛选</template>
    </p>

    <div v-if="filtered.length" class="ct-grid">
      <a
        v-for="r in filtered"
        :key="r.url"
        :href="r.url"
        target="_blank"
        rel="noopener noreferrer"
        class="ct-card"
      >
        <div class="ct-card-head">
          <strong>{{ r.title }}</strong>
          <span class="ct-org">{{ r.org }}</span>
        </div>
        <p class="ct-desc">{{ r.desc }}</p>
        <p v-if="r.tip" class="ct-tip"><Info :size="13" /> {{ r.tip }}</p>
        <span class="ct-go">打开官网 <ExternalLink :size="12" /></span>
      </a>
    </div>

    <div v-else class="ct-empty">
      <SearchX :size="30" />
      <p>没有找到匹配的入口</p>
      <em>换个关键词试试，或清空筛选查看全部。</em>
      <button class="ct-reset" @click="reset">清空搜索与分类</button>
    </div>

    <section class="ct-note">
      <ShieldCheck :size="16" />
      <div>
        <strong>防骗提醒</strong>
        <p>
          报名、缴费、查分请认准官网域名与官方小程序，切勿相信“代报名”“包过”“改分”“内部资料”
          等说法；任何要求向个人账户转账、添加陌生微信/QQ 的都是诈骗。遇到可疑网站可向学校老师或
          当地公安机关核实。
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { Search, X, ExternalLink, Info, SearchX, ShieldCheck } from 'lucide-vue-next'
import { CERT_CATEGORIES, CERT_LINKS } from '../../data/certLinks.js'

const categories = CERT_CATEGORIES
const keyword = ref('')
const activeCat = ref('all')

function countOf(catId) {
  if (catId === 'all') return CERT_LINKS.length
  return CERT_LINKS.filter((r) => r.cat === catId).length
}

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return CERT_LINKS.filter((r) => {
    if (activeCat.value !== 'all' && r.cat !== activeCat.value) return false
    if (!kw) return true
    const hay = [r.title, r.org, r.desc, r.tip, ...(r.kw || [])]
      .join(' ')
      .toLowerCase()
    return hay.includes(kw)
  })
})

function reset() {
  keyword.value = ''
  activeCat.value = 'all'
}
</script>

<style scoped>
.cert-page { max-width: 1040px; margin: 0 auto; padding: 8px 0 48px; }
.ct-hero { padding: 26px 0 6px; }
.ct-kicker { font-size: 12.5px; letter-spacing: .12em; color: var(--c-red); font-weight: 700; }
.ct-title { font-family: var(--font-display); font-size: 30px; color: var(--ink-1); margin: 10px 0 12px; }
.ct-sub { font-size: 14.5px; line-height: 1.85; color: var(--c-text-soft); max-width: 760px; margin: 0; }
.ct-sub b { color: var(--ink-1); }

.ct-search {
  position: relative; display: flex; align-items: center; margin: 20px 0 14px;
  background: var(--c-card, #fff); border: 1px solid var(--c-line); border-radius: 12px;
  padding: 0 14px; transition: border-color .16s ease, box-shadow .16s ease;
}
.ct-search:focus-within { border-color: var(--c-red); box-shadow: var(--shadow-sm); }
.ct-search-ico { color: var(--c-text-mute); flex: none; }
.ct-search-input {
  flex: 1; min-width: 0; border: 0; outline: none; background: transparent;
  font-size: 14.5px; padding: 13px 10px; color: var(--ink-1);
}
.ct-search-input::placeholder { color: var(--c-text-mute); }
.ct-search-clear {
  display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; border: 0; border-radius: 50%; cursor: pointer;
  background: var(--c-fill); color: var(--c-text-soft); flex: none;
}
.ct-search-clear:hover { background: var(--c-line); }

.ct-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.ct-chip {
  display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
  border: 1px solid var(--c-line); background: var(--c-card, #fff); color: var(--c-text-soft);
  border-radius: 999px; padding: 7px 14px; font-size: 13px; transition: all .15s ease;
}
.ct-chip:hover { border-color: var(--c-red); color: var(--c-red); }
.ct-chip.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.ct-chip-n { font-size: 11.5px; opacity: .75; }

.ct-count { font-size: 13px; color: var(--c-text-mute); margin: 20px 2px 12px; }
.ct-count b { color: var(--c-red); }

.ct-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.ct-card {
  position: relative; display: block; padding: 16px 16px 14px; border-radius: var(--r-md);
  background: var(--c-card, #fff); border: 1px solid var(--c-line); color: inherit; text-decoration: none;
  transition: box-shadow .16s ease, border-color .16s ease, transform .16s ease;
}
.ct-card:hover { border-color: var(--c-red); box-shadow: var(--shadow-sm); transform: translateY(-1px); }
.ct-card-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.ct-card-head strong { font-size: 15px; color: var(--ink-1); line-height: 1.45; }
.ct-org { font-size: 11.5px; color: var(--c-text-mute); }
.ct-desc { margin: 8px 0 6px; font-size: 13px; color: var(--c-text-soft); line-height: 1.65; }
.ct-tip {
  display: flex; gap: 5px; align-items: flex-start; margin: 0 0 4px;
  font-size: 12px; color: #8A5F1B; line-height: 1.6;
}
.ct-tip :deep(svg) { flex: none; margin-top: 2px; }
.ct-go { display: inline-flex; align-items: center; gap: 4px; margin-top: 10px; font-size: 12.5px; color: var(--c-red); }

.ct-empty {
  text-align: center; padding: 56px 20px; border: 1px dashed var(--c-line); border-radius: var(--r-md);
  color: var(--c-text-mute); background: var(--c-card, #fff);
}
.ct-empty svg { margin-bottom: 10px; color: var(--c-line); }
.ct-empty p { margin: 0 0 6px; font-size: 15px; color: var(--ink-1); font-weight: 600; }
.ct-empty em { font-style: normal; font-size: 13px; }
.ct-reset {
  margin-top: 16px; border: 1px solid var(--c-red); background: transparent; color: var(--c-red);
  border-radius: 9px; padding: 8px 18px; font-size: 13.5px; cursor: pointer;
}
.ct-reset:hover { background: var(--c-red-soft); }

.ct-note {
  display: flex; gap: 12px; margin-top: 26px; padding: 16px 18px;
  background: var(--c-red-soft); border-radius: var(--r-md);
}
.ct-note > svg { flex: none; color: var(--c-red); margin-top: 2px; }
.ct-note strong { font-size: 14px; color: var(--ink-1); }
.ct-note p { margin: 6px 0 0; font-size: 13px; line-height: 1.75; color: var(--c-text-soft); }

@media (max-width: 720px) {
  .ct-grid { grid-template-columns: 1fr; }
  .ct-title { font-size: 24px; }
  .ct-chips { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; -webkit-overflow-scrolling: touch; }
  .ct-chip { white-space: nowrap; }
}
</style>
