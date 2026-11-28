/**
 * 音乐模块的公开只读 API。
 *
 * 站点已去掉登录：曲库与歌词的 GET 接口在后端是公开的；
 * 音频/封面地址由后端在 /tracks 里签发，带着短期签名，<audio>/<img> 直接可用。
 */

const RAW_BASE = (import.meta.env.VITE_API_BASE || '').trim()

/** API 根地址（生产是 https://api.earth-cn.online，本地为空走 Vite 代理） */
export const API_BASE = RAW_BASE.replace(/\/+$/, '')

/** 把后端返回的相对路径补成可跨域访问的完整地址 */
export function assetUrl(url) {
  if (!url) return ''
  if (/^(https?:|data:|blob:)/i.test(url)) return url
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`
}

async function getJson(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) {
    const e = new Error(`请求失败（HTTP ${res.status}）`)
    e.status = res.status
    throw e
  }
  const json = await res.json()
  if (!json || json.code !== 0) throw new Error((json && json.message) || '请求失败')
  return json.data
}

function normalizeSong(raw) {
  return {
    filename: raw.filename,
    hash: raw.hash || '',
    title: raw.title || raw.name || '未知曲目',
    artist: raw.artist || '未知艺人',
    album: raw.album || '',
    duration: Number(raw.duration) || 0,
    url: assetUrl(raw.url),
    coverUrl: assetUrl(raw.coverUrl),
    hasCover: !!raw.hasCover && !!raw.coverUrl,
    hasLyrics: !!raw.hasLyrics,
    playable: !!raw.playable && !!raw.url,
    quality: raw.quality || '',
  }
}

/** 曲库（全部「我喜欢」，含不可播条目） */
export async function fetchTracks() {
  const data = await getJson('/api/music/tracks')
  return (Array.isArray(data.items) ? data.items : []).map(normalizeSong)
}

/** 已解析的歌词：[{ time, text }] */
export async function fetchLyrics(filename) {
  const data = await getJson(`/api/music/lyrics/${encodeURIComponent(filename)}`)
  return Array.isArray(data.lyrics) ? data.lyrics : []
}
