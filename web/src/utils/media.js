/**
 * 图片压缩 + Supabase Storage 上传工具（发帖图片）
 *
 * 流程：File → createImageBitmap(自动纠正 EXIF 方向) → canvas 压缩（长边 1600 / q0.82）
 *      → 远端：上传 storage 'media' 桶 posts/<uid>/ 路径 → 返回公共 URL
 *      → 本地演示模式：转 dataURL（长边 800 / q0.7，控制 localStorage 体积）
 *
 * 约束：单图原图 ≤ 10MB；一次最多 9 张（调用方控制数量）。
 */

const MAX_EDGE_REMOTE = 1600
const MAX_EDGE_LOCAL = 800
const QUALITY_REMOTE = 0.82
const QUALITY_LOCAL = 0.7
const MAX_INPUT_BYTES = 10 * 1024 * 1024

/**
 * 压缩一张图片
 * @param {File|Blob} file 用户选择的图片
 * @param {{maxEdge?:number, quality?:number, dataUrl?:boolean, objectUrl?:boolean}} opt
 *   dataUrl=false 时不生成 base64（省内存）；objectUrl=true 时额外返回 blob: 预览地址（调用方负责 revoke）
 * @returns {Promise<{blob: Blob, dataUrl: string, previewUrl: string, width:number, height:number}>}
 */
export async function compressImage(file, opt = {}) {
  if (file && file.size > MAX_INPUT_BYTES) {
    throw new Error('图片超过 10MB，请压缩后再试')
  }
  const maxEdge = opt.maxEdge || MAX_EDGE_REMOTE
  const quality = opt.quality || QUALITY_REMOTE

  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('该图片格式暂不支持，请使用 JPG / PNG / WebP')
  }

  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  // 透明 PNG 转 JPEG 时若不铺白底会变成黑块——先填白再画
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('图片处理失败'))),
      'image/jpeg',
      quality
    )
  })
  // 预览优先用 objectURL：base64 会把体积再放大 1.33 倍且要整串拷贝，
  // 9 张 1600px 图同时持有多份 dataURL 是移动端卡顿/白屏的主因
  const needDataUrl = opt.dataUrl !== false
  const dataUrl = needDataUrl ? canvas.toDataURL('image/jpeg', quality) : ''
  const previewUrl = opt.objectUrl ? URL.createObjectURL(blob) : dataUrl
  return { blob, dataUrl, previewUrl, width: w, height: h }
}

function randSuffix() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * 上传一组图片（远端模式）。
 * @param {Array<{blob: Blob}>} items compressImage 的产物列表
 * @param {string} uid 用户 id（Storage 路径前缀，与 RLS 对应）
 * @param {(done:number, total:number)=>void} onProgress
 * @returns {Promise<Array<{url:string, path:string}>>}
 */
export async function uploadImagesToStorage(items, uid, onProgress) {
  const { supabase, rewriteRemoteUrl } = await import('../services/internal.js')
  if (!supabase) throw new Error('Storage 未配置')
  const total = items.length
  let done = 0
  const results = []
  for (const item of items) {
    const path = `posts/${uid}/${randSuffix()}.jpg`
    const { error } = await supabase.storage
      .from('media')
      .upload(path, item.blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
    if (error) throw error
    const { data } = supabase.storage.from('media').getPublicUrl(path)
    // getPublicUrl 永远返回 https://<ref>.supabase.co/...，国内会被 SNI 阻断；
    // 统一改写成当前接入地址（网页即同源 /sb，原生壳走绝对反代），否则新上传的图必然裂开。
    results.push({ url: rewriteRemoteUrl(data.publicUrl), path })
    done += 1
    onProgress?.(done, total)
  }
  return results
}

/** 本地演示模式的压缩参数 */
export const LOCAL_COMPRESS_OPT = { maxEdge: MAX_EDGE_LOCAL, quality: QUALITY_LOCAL }

/* ==================================================================
 * 视频支持
 *
 * 约束（写在最前，防后人放宽出事故）：
 *   - 单视频 ≤ 50MB（Supabase 免费档 Storage 单文件上限），≤ 5 分钟
 *   - 仅 mp4 / webm / mov（quicktime）——视频需要转码能力是重服务，
 *     我们零成本定位，不做服务端转码，要求用户传 mp4 为主
 *   - 封面用 <video> 本地抽帧（0.4s 处），不上传原视频前先不给服务端压力
 * ================================================================== */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024
export const MAX_VIDEO_SECONDS = 300
const VIDEO_MIME_OK = ['video/mp4', 'video/webm', 'video/quicktime']

export function isVideoFile(file) {
  return VIDEO_MIME_OK.includes(file?.type || '')
}

/**
 * 探测视频：时长 / 尺寸 / 封面帧（blob）
 * @param {File} file
 * @returns {Promise<{duration:number, width:number, height:number, posterBlob:Blob}>}
 */
export function probeVideo(file) {
  if (!isVideoFile(file)) throw new Error('仅支持 MP4 / WebM / MOV 视频')
  if (file.size > MAX_VIDEO_BYTES) throw new Error('视频超过 50MB，请压缩后再试')
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.muted = true
    v.playsInline = true
    const cleanup = () => URL.revokeObjectURL(url)
    const fail = (msg) => { cleanup(); reject(new Error(msg)) }
    v.onerror = () => fail('视频无法解析，请确认文件未损坏')
    v.onloadedmetadata = () => {
      const duration = Math.round(v.duration || 0)
      if (duration > MAX_VIDEO_SECONDS) {
        return fail(`视频超过 ${MAX_VIDEO_SECONDS / 60} 分钟，请剪辑后再传`)
      }
      // 跳到 0.4s 抽封面帧：首帧常为黑屏
      v.currentTime = Math.min(0.4, duration / 2)
      v.onseeked = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = v.videoWidth || 640
          canvas.height = v.videoHeight || 360
          const ctx = canvas.getContext('2d')
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
          canvas.toBlob(
            (b) => {
              cleanup()
              if (!b) return reject(new Error('封面抽取失败'))
              resolve({ duration, width: canvas.width, height: canvas.height, posterBlob: b })
            },
            'image/jpeg',
            0.82
          )
        } catch {
          fail('封面抽取失败')
        }
      }
    }
    v.src = url
  })
}

/**
 * 上传一组视频（远端模式）：视频本体 + 封面
 * @returns {Promise<Array<{url:string, poster:string, duration:number, path:string}>>}
 */
export async function uploadVideosToStorage(items, uid, onProgress) {
  const { supabase, rewriteRemoteUrl } = await import('../services/internal.js')
  if (!supabase) throw new Error('Storage 未配置')
  const total = items.length * 2 // 视频 + 封面各算一份进度
  let done = 0
  const results = []
  for (const item of items) {
    const ext = (item.file?.type === 'video/quicktime') ? 'mov' : (item.file?.type || 'video/mp4').split('/')[1]
    const path = `posts/${uid}/${randSuffix()}.${ext}`
    const { error } = await supabase.storage
      .from('media')
      .upload(path, item.file, { contentType: item.file.type, cacheControl: '31536000' })
    if (error) throw error
    const { data } = supabase.storage.from('media').getPublicUrl(path)
    done += 1
    onProgress?.(done, total)

    let posterUrl = ''
    if (item.posterBlob) {
      const posterPath = `posts/${uid}/${randSuffix()}.jpg`
      const { error: perr } = await supabase.storage
        .from('media')
        .upload(posterPath, item.posterBlob, { contentType: 'image/jpeg', cacheControl: '31536000' })
      if (!perr) posterUrl = rewriteRemoteUrl(supabase.storage.from('media').getPublicUrl(posterPath).data.publicUrl)
      done += 1
      onProgress?.(done, total)
    }
    results.push({ url: rewriteRemoteUrl(data.publicUrl), poster: posterUrl, duration: item.duration || 0, path })
  }
  return results
}
