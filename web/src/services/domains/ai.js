/**
 * 领域：AI 材料助手 ai
 *
 * 双模式（页面组件不感知，只调 api.ask()）：
 *  - 本地知识库模式（默认）：未配置 VITE_AI_PROXY_URL 时启用。
 *    对用户问题做关键词检索，语料 = kb.json（question/answer/tags）
 *    + practices.json（pitfalls/outputs 补充）；无网络也能用。
 *  - 联网模式：配置 VITE_AI_PROXY_URL 后，前端 POST {question, context} 到代理，
 *    由代理转发大模型；前端绝不持有任何 API key。代理失败自动降级回本地检索。
 */
import { getData } from '../internal.js'

const PROXY_URL = (import.meta.env.VITE_AI_PROXY_URL || '').trim()
const AI_MODE = PROXY_URL ? 'proxy' : 'local'

const MAX_QUESTION_LEN = 1000

const SUGGESTION_QUESTIONS = [
  '三下乡申报书怎么写',
  '推文怎么投官媒',
  '调研访谈怎么开展',
  '安全预案要点'
]

// 无信息量的疑问词：参与匹配只会制造噪声，从 token 集合中剔除
const STOPWORDS = new Set([
  '什么', '怎么', '怎样', '如何', '哪些', '为什么', '请问', '一下',
  '可以', '我们', '你们', '告诉', '介绍', '是不是', '有没有', '一下'
])

/** 中文按整段 + 二元滑窗切词；英文/数字按词切 */
function tokenize(raw) {
  const text = (raw || '').toLowerCase()
  const tokens = new Set()
  const words = text.match(/[a-z0-9]+/g) || []
  words.forEach((w) => tokens.add(w))
  const cjkSegs = text.match(/[\u4e00-\u9fa5]+/g) || []
  for (const seg of cjkSegs) {
    for (let i = 0; i + 2 <= seg.length; i++) {
      const t = seg.slice(i, i + 2)
      if (!STOPWORDS.has(t)) tokens.add(t)
    }
  }
  return tokens
}

/** 统计 query token 在 hay 中命中的个数 */
function scoreEntry(tokens, hay) {
  const text = (hay || '').toLowerCase()
  let s = 0
  for (const t of tokens) {
    if (text.includes(t)) s++
  }
  return s
}

/** 本地知识库检索：命中返回 answer+来源，未命中返回兜底话术 */
function answerFromLocal(question) {
  const tokens = tokenize(question)

  // 1) 知识库问答（question 权重最高，tags 次之，answer 兜底）
  const kb = getData('kb', [])
  let best = null
  let bestScore = 0
  for (const item of Array.isArray(kb) ? kb : []) {
    const s =
      scoreEntry(tokens, item.question) * 3 +
      scoreEntry(tokens, (item.tags || []).join(' ')) * 2 +
      scoreEntry(tokens, item.answer)
    if (s > bestScore) {
      bestScore = s
      best = item
    }
  }
  if (best && bestScore >= 5) {
    return {
      answer: best.answer,
      source: `来自知识库：${best.question}`,
      mode: AI_MODE,
      matched: true
    }
  }

  // 2) 实践档案 pitfalls/outputs 补充语料
  const practices = getData('practices', [])
  let pBest = null
  let pScore = 0
  for (const p of Array.isArray(practices) ? practices : []) {
    for (const pf of (p.pitfalls || [])) {
      const s = scoreEntry(tokens, pf.content)
      if (s > pScore) {
        pScore = s
        pBest = { item: p, pf }
      }
    }
  }
  if (pBest && pScore >= 3) {
    return {
      answer: `${pBest.pf.content}（经验类型：${pBest.pf.type}）`,
      source: `来自实践经验：${pBest.item.title}`,
      mode: AI_MODE,
      matched: true
    }
  }

  // 3) 兜底
  return {
    answer:
      '这个问题我暂时没有在本地知识库中找到对应条目。你可以换个问法，或从下方建议问题开始；' +
      '如需更深入的解答，可联系平台运营团队补充资料。',
    source: '',
    mode: AI_MODE,
    matched: false,
    suggestions: SUGGESTION_QUESTIONS
  }
}

export default {
  /** 当前 AI 运行状态（页面据此渲染模式徽章） */
  getAiStatus() {
    return Promise.resolve({
      mode: AI_MODE, // 'local' | 'proxy'
      proxyConfigured: Boolean(PROXY_URL)
    })
  },

  /** 建议问题 chips */
  getSuggestionQuestions() {
    return Promise.resolve([...SUGGESTION_QUESTIONS])
  },

  /**
   * 提问。
   * @returns {Promise<{answer:string, source:string, mode:string, matched:boolean, error?:string}>}
   */
  async ask(question) {
    const q = (question || '').toString().trim().slice(0, MAX_QUESTION_LEN)
    if (!q) {
      return { answer: '请输入你的问题。', source: '', mode: AI_MODE, matched: false }
    }

    if (AI_MODE === 'proxy') {
      try {
        const res = await fetch(PROXY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: q, context: '三下乡社会实践材料助手' })
        })
        if (!res.ok) throw new Error('proxy status ' + res.status)
        const data = await res.json()
        const answer = data.answer || data.reply || '（代理未返回 answer 字段）'
        return {
          answer,
          source: data.source || '来自联网大模型',
          mode: 'proxy',
          matched: true
        }
      } catch (e) {
        // 代理不可用 → 降级本地知识库，弱网仍可用
        const local = answerFromLocal(q)
        local.mode = 'proxy-degraded'
        local.error = '联网 AI 暂不可用，已自动切换为本地知识库回答。'
        return local
      }
    }

    return answerFromLocal(q)
  }
}
