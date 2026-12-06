<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '../components/Icon.vue'
import CoverArt from '../components/CoverArt.vue'
import TrackRow from '../components/TrackRow.vue'
import { fetchLyrics, fetchTracks } from '../api/music'
import { buildNextShuffleOrder, buildShuffleOrder } from '../lib/shuffle'

/* ------------------------------------------------------------------ 常量 */

const MP_SCRIPT = '/m/dist/musicplayer.js?v=20261107-a'
const STORE_LAST = 'yc:last'
const STORE_VOL = 'yc:volume'
const STORE_MODE = 'yc:mode'

const VIEWS = [
  { key: 'discover', label: '发现', icon: 'discover' },
  { key: 'search', label: '搜索', icon: 'search' },
  { key: 'library', label: '曲库', icon: 'library' },
]

const MODES = {
  list: { icon: 'repeat', label: '列表循环' },
  single: { icon: 'repeat-one', label: '单曲循环' },
  shuffle: { icon: 'shuffle', label: '随机播放' },
}

/* ------------------------------------------------------------------ 状态 */

const view = ref('discover')
const mainEl = ref(null)
const mp = ref(null)
const audio = ref(null)

const tracks = ref([])
const loading = ref(true)
const loadError = ref('')
const toast = ref('')

const current = ref(null)
const isPlaying = ref(false)
const cur = ref(0)
const dur = ref(0)
const seeking = ref(false)
const vol = ref(80)
const muted = ref(false)
const mode = ref('list')

// 随机播放的「本轮顺序」：洗完一轮才重洗，避免连听十几首撞歌
const shuffleOrder = ref([])
const shufflePos = ref(-1)

const accent = ref('#1ed760')
const accentInk = ref('#0b0b0c')
const accentSoft = ref('rgba(30, 215, 96, 0.18)')

const lyrics = ref([])
const lyricsOpen = ref(false)
const lyricIdx = ref(-1)
const lyricsBox = ref(null)

const query = ref('')
const searchInput = ref(null)
const filter = ref('all')
const sort = ref('default')
const showLimit = ref(200)

const last = ref(readJson(STORE_LAST))
const savedSession = ref(null)

const scriptReady = ref(false)
let refreshing = false
let bound = false
let rafId = 0
let lyricSeq = 0
let lastPosAt = 0
let toastTimer = 0

/* ------------------------------------------------------------------ 工具 */

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 隐私模式 / 配额满：忽略 */
  }
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, Number(n) || 0))
}

function fmt(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

function showToast(message) {
  toast.value = message
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, 2400)
}

/* ------------------------------------------------------------------ 派生数据 */

const playerList = computed(() => tracks.value.filter((t) => t.playable && t.url))
const playableCount = computed(() => playerList.value.length)

const currentIndex = computed(() => {
  const song = current.value
  if (!song) return -1
  return playerList.value.findIndex((t) => t.filename === song.filename)
})

const featured = computed(() => {
  const list = playerList.value
  if (!list.length) return null
  const day = Math.floor(Date.now() / 86_400_000)
  return list[day % list.length]
})

const todayLabel = computed(() => {
  const d = new Date()
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`
})

const continueTrack = computed(() => {
  const saved = last.value
  if (!saved || !saved.filename) return null
  return tracks.value.find((t) => t.filename === saved.filename && t.playable) || null
})

const recentTracks = computed(() => tracks.value.slice(0, 8))

// 曲库没有专辑元数据（同步接口只回艺人），所以「卡片网格」按艺人来分：
// 封面色块 + 艺人名 + 曲目数，点开从这位艺人的第一首开始播。
const artists = computed(() => {
  const map = new Map()
  for (const t of tracks.value) {
    const name = String(t.artist || '').trim()
    if (!name) continue
    const hit = map.get(name)
    if (hit) {
      hit.count += 1
      if (!hit.coverUrl && t.coverUrl) hit.coverUrl = t.coverUrl
      if (!hit.first.playable && t.playable) hit.first = t
    } else {
      map.set(name, { name, coverUrl: t.coverUrl, count: 1, first: t })
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 8)
})

const hotArtists = computed(() => [...new Set(tracks.value.map((t) => t.artist).filter(Boolean))].slice(0, 8))

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return []
  return tracks.value
    .filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q))
    .slice(0, 300)
})

const library = computed(() => {
  let list = tracks.value
  if (filter.value === 'playable') list = list.filter((t) => t.playable)
  else if (filter.value === 'locked') list = list.filter((t) => !t.playable)
  if (sort.value === 'title') list = [...list].sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'))
  else if (sort.value === 'artist') list = [...list].sort((a, b) => a.artist.localeCompare(b.artist, 'zh-Hans-CN'))
  return list
})

const libraryShown = computed(() => library.value.slice(0, showLimit.value))

const modeIcon = computed(() => MODES[mode.value]?.icon || 'repeat')
const modeLabel = computed(() => MODES[mode.value]?.label || '列表循环')

const accentStyle = computed(() => ({
  '--accent': accent.value,
  '--accent-ink': accentInk.value,
  '--accent-soft': accentSoft.value,
}))

/* ------------------------------------------------------------------ 交互状态 */

watch(view, async (v) => {
  if (mainEl.value) mainEl.value.scrollTop = 0
  if (v === 'search') {
    await nextTick()
    searchInput.value?.focus()
  }
})

watch([filter, sort], () => {
  showLimit.value = 200
})

watch(lyricIdx, async () => {
  await nextTick()
  const hit = lyricsBox.value?.querySelector('.lyric.on')
  hit?.scrollIntoView({ block: 'center', behavior: 'smooth' })
})

/* ------------------------------------------------------------------ 初始化 */

onMounted(() => {
  document.title = '夜场音乐'
  vol.value = clamp(localStorage.getItem(STORE_VOL) ?? 80, 0, 100)
  if (!vol.value) vol.value = 80
  const storedMode = localStorage.getItem(STORE_MODE)
  mode.value = storedMode && MODES[storedMode] ? storedMode : 'list'
  window.addEventListener('keydown', onKey)
  window.addEventListener('beforeunload', persistPositionNow)
  initEngine()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('beforeunload', persistPositionNow)
  stopTick()
  persistPosition(true)
})

async function initEngine() {
  loading.value = true
  loadError.value = ''
  try {
    const saved = last.value ? { ...last.value } : null
    savedSession.value = saved
    tracks.value = await fetchTracks()
    await loadScript()
    await nextTick()
    const el = mp.value
    if (!el) throw new Error('播放器未就绪')
    scriptReady.value = true
    audio.value = el.audio
    if (!bound) {
      bindEngine(el)
      bound = true
    }
    el.setSongs(playerList.value)
    if (saved) {
      // setSongs 会静默选中第 0 首并覆盖 last，这里把上次的进度写回去
      last.value = { ...saved }
      persistLast()
    }
    restoreSession(el, saved)
  } catch (e) {
    console.error('[listen] 初始化失败', e)
    loadError.value = e?.message || '加载失败'
  } finally {
    loading.value = false
  }
}

function loadScript() {
  if (window.customElements.get('music-player')) return Promise.resolve()
  if (window.__mpScriptPromise) return window.__mpScriptPromise
  window.__mpScriptPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = MP_SCRIPT
    s.onload = () => {
      if (window.customElements.get('music-player')) resolve()
      else reject(new Error('播放器脚本未注册组件'))
    }
    s.onerror = () => reject(new Error('播放器脚本加载失败'))
    document.head.appendChild(s)
  })
  return window.__mpScriptPromise
}

function bindEngine(el) {
  el.addEventListener('musicplayer:change', onChange)
  el.addEventListener('musicplayer:error', onEngineError)

  const a = el.audio
  a.volume = clamp(vol.value, 0, 100) / 100
  a.muted = false
  a.addEventListener('play', onPlay)
  a.addEventListener('pause', onPause)
  a.addEventListener('loadedmetadata', syncDuration)
  a.addEventListener('durationchange', syncDuration)
  a.addEventListener('volumechange', onVolumeChange)

  installNextMode(el)
  setupMediaSession()
}

/* ------------------------------------------------------------------ 播放引擎 */

function onChange(e) {
  const song = e?.detail?.song || null
  current.value = song
  if (mode.value === 'shuffle') {
    const index = Number.isInteger(e?.detail?.index) ? e.detail.index : -1
    syncShuffle(index)
  }
  cur.value = 0
  dur.value = Number(song?.duration) || 0
  lyrics.value = []
  lyricIdx.value = -1

  if (song) {
    document.title = `${song.title} · 夜场音乐`
    last.value = {
      filename: song.filename,
      title: song.title,
      artist: song.artist,
      coverUrl: song.coverUrl,
      position: 0,
    }
    persistLast()
    loadLyrics(song.filename)
    updateAccent(song.coverUrl)
    setMediaMetadata(song)
  } else {
    document.title = '夜场音乐'
  }
}

function restoreSession(el, saved) {
  const a = el.audio
  if (!saved || !saved.filename) return
  const index = playerList.value.findIndex((t) => t.filename === saved.filename)
  if (index < 0) return

  const target = Number(saved.position) || 0
  let applied = false
  const apply = () => {
    if (applied) return
    applied = true
    if (target > 0 && a.duration && target < a.duration - 0.5) {
      try {
        a.currentTime = target
      } catch {
        /* 元数据未就绪 */
      }
    }
  }
  a.addEventListener('loadedmetadata', apply)
  el.playSong(index, true)
  if (a.readyState >= 1) apply()
}

function installNextMode(el) {
  const original = el.nextSong.bind(el)
  el.__origNext = original
  el.nextSong = () => {
    if (mode.value === 'single') {
      try {
        el.audio.currentTime = 0
      } catch {
        /* 忽略 */
      }
      el.audio.play().catch(() => {})
      return
    }
    if (mode.value === 'shuffle' && playerList.value.length > 1) {
      shuffleNext()
      return
    }
    original()
  }
}

/* 随机播放：一轮内不重复；一轮听完后重洗，且避开上一轮最后一首。 */
function syncShuffle(index) {
  const n = playerList.value.length
  if (!n) {
    shuffleOrder.value = []
    shufflePos.value = -1
    return
  }
  const wanted = Number.isInteger(index) && index >= 0 && index < n ? index : currentIndex.value
  if (wanted < 0) {
    shuffleOrder.value = buildShuffleOrder(n, -1)
    shufflePos.value = -1
    return
  }
  const at = shuffleOrder.value.indexOf(wanted)
  if (shuffleOrder.value.length !== n || at < 0) {
    shuffleOrder.value = buildShuffleOrder(n, wanted)
    shufflePos.value = 0
  } else {
    shufflePos.value = at
  }
}

function shuffleNext() {
  const el = mp.value
  const n = playerList.value.length
  if (!el || !n) return
  const index = currentIndex.value
  if (index < 0) {
    if (shuffleOrder.value.length !== n) syncShuffle(0)
    shufflePos.value = 0
    el.playSong(shuffleOrder.value[0], false)
    return
  }
  if (shuffleOrder.value.length !== n) syncShuffle(index)
  if (shufflePos.value + 1 >= n) {
    shuffleOrder.value = buildNextShuffleOrder(n, index)
    shufflePos.value = 0
    el.playSong(shuffleOrder.value[0], false)
    return
  }
  shufflePos.value += 1
  el.playSong(shuffleOrder.value[shufflePos.value], false)
}

function shufflePrev() {
  const el = mp.value
  const n = playerList.value.length
  if (!el || !n) return
  if (shuffleOrder.value.length !== n) syncShuffle(currentIndex.value)
  if (shufflePos.value > 0) {
    shufflePos.value -= 1
    el.playSong(shuffleOrder.value[shufflePos.value], false)
    return
  }
  try {
    el.audio.currentTime = 0
  } catch {
    /* 元数据未就绪 */
  }
}

function onPlay() {
  isPlaying.value = true
  startTick()
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing'
}

function onPause() {
  isPlaying.value = false
  stopTick()
  syncTimeOnce()
  persistPosition(true)
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'
}

function syncDuration() {
  const a = audio.value
  if (!a) return
  if (a.duration && Number.isFinite(a.duration)) dur.value = a.duration
  cur.value = a.currentTime || 0
}

function syncTimeOnce() {
  const a = audio.value
  if (!a) return
  cur.value = a.currentTime || 0
  if (a.duration && Number.isFinite(a.duration)) dur.value = a.duration
  updateLyric()
}

function startTick() {
  if (rafId) return
  rafId = requestAnimationFrame(tick)
}

function stopTick() {
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
}

let mediaTickAt = 0
function tick() {
  const a = audio.value
  if (a && !seeking.value) {
    cur.value = a.currentTime || 0
    if (a.duration && Number.isFinite(a.duration)) dur.value = a.duration
  }
  updateLyric()
  if (a && !a.paused) {
    persistPosition()
    const now = Date.now()
    if (now - mediaTickAt > 1000) {
      mediaTickAt = now
      updatePositionState()
    }
  }
  rafId = requestAnimationFrame(tick)
}

function toggle() {
  if (!playerList.value.length) {
    showToast('曲库还没有可播放的歌曲')
    return
  }
  if (!current.value) {
    playTrack(playerList.value[0])
    return
  }
  mp.value?.togglePlay()
}

function playTrack(track) {
  if (!track) return
  if (!track.playable || !track.url) {
    showToast('这首暂时没有在线音源')
    return
  }
  const index = playerList.value.findIndex((t) => t.filename === track.filename)
  if (index >= 0) mp.value?.play(index)
}

function playArtist(artist) {
  if (artist?.first) playTrack(artist.first)
}

function next() {
  mp.value?.nextSong()
}

function prev() {
  const el = mp.value
  if (!el) return
  if (el.audio && el.audio.currentTime > 3) {
    el.audio.currentTime = 0
    return
  }
  if (mode.value === 'shuffle') {
    shufflePrev()
    return
  }
  el.prevSong()
}

function cycleMode() {
  const order = ['list', 'single', 'shuffle']
  mode.value = order[(order.indexOf(mode.value) + 1) % order.length]
  localStorage.setItem(STORE_MODE, mode.value)
  if (mode.value === 'shuffle') {
    syncShuffle(currentIndex.value)
    showToast('随机播放 · 本轮不重复')
    return
  }
  showToast(modeLabel.value)
}

function onSeekInput(e) {
  const value = Number(e.target.value)
  cur.value = value
  const a = audio.value
  if (a && Number.isFinite(value)) {
    try {
      a.currentTime = value
    } catch {
      /* 元数据未就绪 */
    }
  }
}

function onVolume(e) {
  const value = clamp(e.target.value, 0, 100)
  vol.value = value
  const a = audio.value
  if (a) {
    a.volume = value / 100
    if (value > 0 && a.muted) a.muted = false
  }
  localStorage.setItem(STORE_VOL, String(value))
}

function onVolumeChange() {
  const a = audio.value
  if (!a) return
  vol.value = Math.round((a.volume || 0) * 100)
  muted.value = !!a.muted
}

function toggleMute() {
  const a = audio.value
  if (!a) return
  a.muted = !a.muted
  muted.value = a.muted
}

/* ------------------------------------------------------------------ 续签与错误 */

async function onEngineError() {
  if (refreshing) return
  refreshing = true
  try {
    const fresh = await fetchTracks()
    const byName = new Map(fresh.map((s) => [s.filename, s]))
    for (const song of tracks.value) {
      const hit = byName.get(song.filename)
      if (!hit) continue
      song.url = hit.url
      song.coverUrl = hit.coverUrl
      song.hasCover = hit.hasCover
    }
    const index = current.value
      ? playerList.value.findIndex((t) => t.filename === current.value.filename)
      : -1
    if (index >= 0) mp.value?.playSong(index, false)
  } catch {
    showToast('音频加载失败，请稍后重试')
  } finally {
    window.setTimeout(() => {
      refreshing = false
    }, 3000)
  }
}

/* ------------------------------------------------------------------ 歌词 */

async function loadLyrics(filename) {
  if (!filename) return
  const seq = ++lyricSeq
  lyrics.value = []
  try {
    const arr = await fetchLyrics(filename)
    if (seq === lyricSeq) lyrics.value = arr
  } catch {
    if (seq === lyricSeq) lyrics.value = []
  }
}

function updateLyric() {
  const list = lyrics.value
  if (!list.length) {
    lyricIdx.value = -1
    return
  }
  const t = cur.value
  let idx = -1
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].time <= t) idx = i
    else break
  }
  lyricIdx.value = idx
}

function seekToLyric(time) {
  const a = audio.value
  if (!a) return
  try {
    a.currentTime = Math.max(0, Number(time) || 0)
  } catch {
    /* 忽略 */
  }
}

/* ------------------------------------------------------------------ 封面取色 */

const accentCache = new Map()

async function updateAccent(url) {
  if (!url) {
    applyAccent([30, 215, 96])
    return
  }
  if (accentCache.has(url)) {
    applyAccent(accentCache.get(url))
    return
  }
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  try {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 18
    canvas.height = 18
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0, 18, 18)
    const data = ctx.getImageData(0, 0, 18, 18).data
    let r = 0
    let g = 0
    let b = 0
    let weight = 0
    for (let i = 0; i < data.length; i += 4) {
      const pr = data[i]
      const pg = data[i + 1]
      const pb = data[i + 2]
      const max = Math.max(pr, pg, pb)
      const min = Math.min(pr, pg, pb)
      const sat = (max - min) / 255
      const lum = (0.2126 * pr + 0.7152 * pg + 0.0722 * pb) / 255
      const w = sat * 2 + (lum > 0.12 ? 0.35 : 0.05)
      r += pr * w
      g += pg * w
      b += pb * w
      weight += w
    }
    if (!weight) throw new Error('no pixels')
    const rgb = [Math.round(r / weight), Math.round(g / weight), Math.round(b / weight)]
    // 深色封面提取出来的颜色往往太暗，提亮到能当强调色用的亮度
    const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255
    if (lum < 0.42) {
      const k = Math.min(2.6, 0.42 / Math.max(lum, 0.06))
      rgb[0] = Math.min(255, Math.round(rgb[0] * k))
      rgb[1] = Math.min(255, Math.round(rgb[1] * k))
      rgb[2] = Math.min(255, Math.round(rgb[2] * k))
    }
    const max = Math.max(...rgb)
    const min = Math.min(...rgb)
    if ((max - min) / 255 < 0.08) {
      // 灰蒙蒙的封面不配当强调色，退回品牌绿
      applyAccent([30, 215, 96])
      return
    }
    accentCache.set(url, rgb)
    applyAccent(rgb)
  } catch {
    applyAccent([30, 215, 96])
  }
}

function applyAccent(rgb) {
  const [r, g, b] = rgb
  accent.value = `rgb(${r}, ${g}, ${b})`
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  accentInk.value = lum > 0.62 ? '#0b0b0c' : '#ffffff'
  accentSoft.value = `rgba(${r}, ${g}, ${b}, 0.18)`
}

/* ------------------------------------------------------------------ 媒体会话 */

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return
  const ms = navigator.mediaSession
  const safe = (name, handler) => {
    try {
      ms.setActionHandler(name, handler)
    } catch {
      /* 浏览器不支持该动作 */
    }
  }
  safe('play', () => audio.value?.play().catch(() => {}))
  safe('pause', () => audio.value?.pause())
  safe('previoustrack', prev)
  safe('nexttrack', next)
  safe('seekbackward', () => {
    if (audio.value) audio.value.currentTime = Math.max(0, audio.value.currentTime - 10)
  })
  safe('seekforward', () => {
    if (audio.value) audio.value.currentTime = Math.min(audio.value.duration || 0, audio.value.currentTime + 10)
  })
}

function setMediaMetadata(song) {
  if (!('mediaSession' in navigator) || !song || !('MediaMetadata' in window)) return
  const artwork = song.coverUrl
    ? [{ src: song.coverUrl, sizes: '512x512', type: 'image/jpeg' }]
    : []
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.title,
      artist: song.artist,
      album: song.album || '夜场音乐',
      artwork,
    })
  } catch {
    /* 忽略 */
  }
}

function updatePositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return
  const a = audio.value
  if (!a || !a.duration || !Number.isFinite(a.duration)) return
  try {
    navigator.mediaSession.setPositionState({
      duration: a.duration,
      playbackRate: a.playbackRate || 1,
      position: Math.min(a.currentTime || 0, a.duration),
    })
  } catch {
    /* 忽略 */
  }
}

/* ------------------------------------------------------------------ 持久化 */

function persistLast() {
  if (last.value) writeJson(STORE_LAST, last.value)
}

function persistPosition(force = false) {
  const a = audio.value
  if (!a || !last.value) return
  const now = Date.now()
  if (!force && now - lastPosAt < 4000) return
  lastPosAt = now
  last.value = { ...last.value, position: a.currentTime || 0 }
  persistLast()
}

function persistPositionNow() {
  persistPosition(true)
}

/* ------------------------------------------------------------------ 键盘 */

function onKey(e) {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
  const tag = (e.target?.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return

  switch (e.key) {
    case ' ':
      e.preventDefault()
      toggle()
      break
    case 'ArrowLeft':
      if (audio.value) audio.value.currentTime = Math.max(0, audio.value.currentTime - 5)
      break
    case 'ArrowRight':
      if (audio.value) {
        audio.value.currentTime = Math.min(audio.value.duration || 0, audio.value.currentTime + 5)
      }
      break
    case 'ArrowUp':
      e.preventDefault()
      onVolume({ target: { value: clamp(vol.value + 5, 0, 100) } })
      break
    case 'ArrowDown':
      e.preventDefault()
      onVolume({ target: { value: clamp(vol.value - 5, 0, 100) } })
      break
    case 'm':
    case 'M':
      toggleMute()
      break
    case 'Escape':
      if (lyricsOpen.value) lyricsOpen.value = false
      break
    case '/':
      e.preventDefault()
      view.value = 'search'
      break
    default:
      break
  }
}
</script>

<template>
  <div class="app" :style="accentStyle">
    <aside class="side">
      <button type="button" class="brand" aria-label="夜场音乐 首页" @click="view = 'discover'">
        <img class="brand__logo" src="/logo.png" alt="" width="34" height="34" />
        <span class="brand__name">夜场音乐</span>
      </button>

      <nav class="nav" aria-label="主导航">
        <button
          v-for="item in VIEWS"
          :key="item.key"
          type="button"
          class="nav__item"
          :class="{ on: view === item.key }"
          :aria-current="view === item.key ? 'page' : undefined"
          @click="view = item.key"
        >
          <Icon :name="item.icon" :size="20" />
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <div class="side__foot">
        <p>{{ tracks.length }} 首 · {{ playableCount }} 首可播放</p>
        <p class="side__src">曲库来自酷狗音乐「我喜欢」</p>
      </div>
    </aside>

    <header class="topbar">
      <button type="button" class="brand brand--sm" aria-label="夜场音乐 首页" @click="view = 'discover'">
        <img class="brand__logo" src="/logo.png" alt="" width="30" height="30" />
        <span class="brand__name">夜场音乐</span>
      </button>
      <button type="button" class="topbar__btn" aria-label="搜索" @click="view = 'search'">
        <Icon name="search" :size="20" />
      </button>
    </header>

    <main ref="mainEl" class="main" :aria-busy="loading">
      <div v-if="loading" class="state">
        <span class="spinner" aria-hidden="true" />
        <p>正在加载曲库…</p>
      </div>

      <div v-else-if="loadError" class="state">
        <p>曲库加载失败</p>
        <p class="state__sub">{{ loadError }}</p>
        <button type="button" class="btn" @click="initEngine">重试</button>
      </div>

      <div v-else-if="!tracks.length" class="state">
        <p>曲库还是空的</p>
        <p class="state__sub">先在后台同步一次「我喜欢」再回来。</p>
      </div>

      <template v-else>
        <!-- 发现 -->
        <section v-if="view === 'discover'" class="view">
          <div class="view__inner">
            <div v-if="featured" class="hero">
              <div
                class="hero__bg"
                aria-hidden="true"
                :style="featured.coverUrl ? { backgroundImage: 'url(' + featured.coverUrl + ')' } : null"
              />
              <div class="hero__scrim" aria-hidden="true" />
              <div class="hero__body">
                <CoverArt
                  class="hero__cover"
                  :src="featured.coverUrl"
                  :alt="featured.album || featured.title"
                  eager
                />
                <div class="hero__copy">
                  <p class="eyebrow">编辑推荐 · {{ todayLabel }}</p>
                  <h1 class="hero__title">{{ featured.title }}</h1>
                  <p class="hero__sub">
                    {{ featured.artist }}<template v-if="featured.album"> · {{ featured.album }}</template>
                  </p>
                  <div class="hero__actions">
                    <button type="button" class="btn btn--accent" @click="playTrack(featured)">
                      <Icon name="play" :size="18" />
                      <span>播放</span>
                    </button>
                    <span class="hero__hint">今日从 {{ playableCount }} 首可播放曲目里挑一首</span>
                  </div>
                </div>
              </div>
            </div>

            <section v-if="continueTrack" class="section">
              <div class="section__head">
                <h2>继续听</h2>
                <span class="section__hint">上次停在 {{ fmt(last?.position || savedSession?.position || 0) }}</span>
              </div>
              <button type="button" class="continue" @click="playTrack(continueTrack)">
                <CoverArt class="continue__cover" :src="continueTrack.coverUrl" :alt="continueTrack.album || continueTrack.title" radius="sm" />
                <span class="continue__text">
                  <strong>{{ continueTrack.title }}</strong>
                  <span>{{ continueTrack.artist }}</span>
                </span>
                <span class="continue__go" aria-hidden="true"><Icon name="play" :size="18" /></span>
              </button>
            </section>

            <section v-if="artists.length" class="section">
              <div class="section__head">
                <h2>常听艺人</h2>
                <span class="section__hint">点开即从这位艺人的第一首播放</span>
              </div>
              <div class="artist-grid">
                <button
                  v-for="artist in artists"
                  :key="artist.name"
                  type="button"
                  class="artist"
                  @click="playArtist(artist)"
                >
                  <CoverArt class="artist__cover" :src="artist.coverUrl" :alt="artist.name" />
                  <span class="artist__name">{{ artist.name }}</span>
                  <span class="artist__sub">{{ artist.count }} 首</span>
                </button>
              </div>
            </section>

            <section class="section">
              <div class="section__head">
                <h2>新入库</h2>
                <button type="button" class="section__link" @click="view = 'library'">
                  全部 {{ tracks.length }} 首
                </button>
              </div>
              <ul class="list">
                <TrackRow
                  v-for="(track, i) in recentTracks"
                  :key="track.filename"
                  :track="track"
                  :index="i + 1"
                  :active="current?.filename === track.filename"
                  :playing="isPlaying"
                  @play="playTrack"
                />
              </ul>
            </section>
          </div>
        </section>

        <!-- 搜索 -->
        <section v-else-if="view === 'search'" class="view">
          <div class="view__inner">
            <div class="search">
              <span class="search__icon" aria-hidden="true"><Icon name="search" :size="20" /></span>
              <input
                ref="searchInput"
                v-model="query"
                class="search__input"
                type="search"
                placeholder="搜索歌曲、艺人或专辑"
                aria-label="搜索歌曲、艺人或专辑"
                autocomplete="off"
              />
              <button
                v-if="query"
                type="button"
                class="search__clear"
                aria-label="清空搜索"
                @click="query = ''"
              >
                <Icon name="close" :size="16" />
              </button>
            </div>

            <template v-if="query.trim()">
              <p class="result-meta">{{ results.length }} 个结果</p>
              <ul v-if="results.length" class="list">
                <TrackRow
                  v-for="(track, i) in results"
                  :key="track.filename"
                  :track="track"
                  :index="i + 1"
                  :active="current?.filename === track.filename"
                  :playing="isPlaying"
                  @play="playTrack"
                />
              </ul>
              <div v-else class="empty">
                <p>没有找到「{{ query }}」</p>
                <p class="empty__sub">试试艺人名、专辑名，或者更短的关键词。</p>
              </div>
            </template>

            <div v-else class="empty">
              <p>搜点什么呢？</p>
              <p class="empty__sub">试试这些艺人：</p>
              <div class="chips">
                <button v-for="artist in hotArtists" :key="artist" type="button" class="chip" @click="query = artist">
                  {{ artist }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- 曲库 -->
        <section v-else class="view">
          <div class="view__inner">
            <header class="page-head">
              <p class="eyebrow">LIBRARY</p>
              <h1 class="page-title">曲库</h1>
              <p class="page-sub">{{ tracks.length }} 首 · {{ playableCount }} 首可播放</p>
            </header>

            <div class="toolbar">
              <div class="chips" role="group" aria-label="筛选">
                <button type="button" class="chip" :class="{ on: filter === 'all' }" @click="filter = 'all'">
                  全部
                </button>
                <button type="button" class="chip" :class="{ on: filter === 'playable' }" @click="filter = 'playable'">
                  可播放
                </button>
                <button type="button" class="chip" :class="{ on: filter === 'locked' }" @click="filter = 'locked'">
                  暂无音源
                </button>
              </div>
              <label class="sort">
                <span class="sr-only">排序</span>
                <select v-model="sort" class="sort__select">
                  <option value="default">默认顺序</option>
                  <option value="title">按标题</option>
                  <option value="artist">按艺人</option>
                </select>
              </label>
            </div>

            <div class="list-head" aria-hidden="true">
              <span>#</span>
              <span />
              <span class="list-head__title">标题</span>
              <span class="list-head__dur">时长</span>
              <span />
            </div>

            <ul class="list">
              <TrackRow
                v-for="(track, i) in libraryShown"
                :key="track.filename"
                :track="track"
                :index="i + 1"
                :active="current?.filename === track.filename"
                :playing="isPlaying"
                @play="playTrack"
              />
            </ul>

            <div v-if="libraryShown.length < library.length" class="more">
              <button type="button" class="btn" @click="showLimit += 300">
                显示更多（还有 {{ library.length - libraryShown.length }} 首）
              </button>
            </div>

            <p v-if="!library.length" class="empty">这个筛选下没有曲目。</p>
          </div>
        </section>
      </template>
    </main>

    <Transition name="sheet">
      <aside v-if="lyricsOpen" class="lyrics" aria-label="歌词">
        <header class="lyrics__head">
          <div>
            <p class="eyebrow">LYRICS</p>
            <h2>{{ current?.title || '歌词' }}</h2>
          </div>
          <button type="button" class="ctrl" aria-label="关闭歌词" @click="lyricsOpen = false">
            <Icon name="close" :size="18" />
          </button>
        </header>
        <p v-if="!current" class="empty">还没有开始播放。</p>
        <p v-else-if="!lyrics.length" class="empty">这首歌还没有歌词。</p>
        <div v-else ref="lyricsBox" class="lyrics__body">
          <button
            v-for="(line, i) in lyrics"
            :key="i"
            type="button"
            class="lyric"
            :class="{ on: i === lyricIdx }"
            @click="seekToLyric(line.time)"
          >
            {{ line.text || '· · ·' }}
          </button>
        </div>
      </aside>
    </Transition>

    <footer class="player" aria-label="播放器">
      <div class="player__left">
        <CoverArt
          class="player__cover"
          :src="current?.coverUrl"
          :alt="current?.album || '未在播放'"
          radius="sm"
          :icon-size="18"
        />
        <div class="player__meta">
          <strong class="player__title">{{ current?.title || '未在播放' }}</strong>
          <span class="player__artist">{{ current?.artist || '从曲库挑一首开始' }}</span>
        </div>
      </div>

      <div class="player__center">
        <div class="controls">
          <button type="button" class="ctrl ctrl--mode" :aria-label="modeLabel" :title="modeLabel" @click="cycleMode">
            <Icon :name="modeIcon" :size="16" />
          </button>
          <button type="button" class="ctrl" aria-label="上一首" @click="prev">
            <Icon name="prev" :size="18" />
          </button>
          <button
            type="button"
            class="ctrl ctrl--play"
            :aria-label="isPlaying ? '暂停' : '播放'"
            @click="toggle"
          >
            <Icon :name="isPlaying ? 'pause' : 'play'" :size="20" />
          </button>
          <button type="button" class="ctrl" aria-label="下一首" @click="next">
            <Icon name="next" :size="18" />
          </button>
          <button
            type="button"
            class="ctrl ctrl--mute"
            :aria-label="muted ? '取消静音' : '静音'"
            @click="toggleMute"
          >
            <Icon :name="muted ? 'mute' : 'volume'" :size="16" />
          </button>
        </div>

        <div class="progress">
          <span class="progress__time">{{ fmt(cur) }}</span>
          <input
            class="range"
            type="range"
            min="0"
            :max="Math.max(dur, 0)"
            step="0.1"
            :value="cur"
            aria-label="播放进度"
            :disabled="!current"
            @input="onSeekInput"
          />
          <span class="progress__time">{{ fmt(dur) }}</span>
        </div>
      </div>

      <div class="player__right">
        <button
          type="button"
          class="ctrl ctrl--lyrics"
          :class="{ on: lyricsOpen }"
          aria-label="歌词"
          :aria-pressed="lyricsOpen"
          @click="lyricsOpen = !lyricsOpen"
        >
          <Icon name="lyrics" :size="18" />
        </button>
        <div class="volume">
          <button
            type="button"
            class="ctrl"
            :aria-label="muted ? '取消静音' : '静音'"
            @click="toggleMute"
          >
            <Icon :name="muted ? 'mute' : 'volume'" :size="16" />
          </button>
          <input
            class="range range--vol"
            type="range"
            min="0"
            max="100"
            step="1"
            :value="muted ? 0 : vol"
            aria-label="音量"
            @input="onVolume"
          />
        </div>
      </div>
    </footer>

    <nav class="tabs" aria-label="移动端导航">
      <button
        v-for="item in VIEWS"
        :key="item.key"
        type="button"
        class="tabs__item"
        :class="{ on: view === item.key }"
        :aria-current="view === item.key ? 'page' : undefined"
        @click="view = item.key"
      >
        <Icon :name="item.icon" :size="20" />
        <span>{{ item.label }}</span>
      </button>
    </nav>

    <Transition name="fade">
      <div v-if="toast" class="toast" role="status">{{ toast }}</div>
    </Transition>

    <music-player ref="mp" class="mp-hidden" />
  </div>
</template>

<style scoped>
/* ------------------------------------------------------------------ 外壳 */

.app {
  --player-total: calc(var(--player-h) + env(safe-area-inset-bottom, 0px));
  position: relative;
  height: 100dvh;
  overflow: hidden;
  background: var(--bg-base);
}

.side {
  position: fixed;
  top: 0;
  left: 0;
  bottom: var(--player-total);
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: var(--sidebar-w);
  padding: 22px 14px 18px;
  background: var(--bg-base);
  border-right: 1px solid var(--line);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  color: var(--text-primary);
}

.brand__logo {
  width: 34px;
  height: 34px;
  filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.45));
}

.brand__name {
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.2px;
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.nav__item {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 44px;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 14px;
  font-weight: 600;
  transition:
    background var(--dur-fast) var(--ease),
    color var(--dur-fast) var(--ease);
}

.nav__item:hover {
  color: var(--text-primary);
  background: var(--bg-surface);
}

.nav__item.on {
  color: var(--text-primary);
  background: var(--bg-surface);
}

.nav__item.on svg {
  color: var(--accent);
}

.side__foot {
  margin-top: auto;
  padding: 0 10px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-faint);
}

.side__src {
  color: var(--text-faint);
  opacity: 0.8;
}

.topbar {
  display: none;
}

.main {
  position: absolute;
  top: 0;
  right: 0;
  bottom: var(--player-total);
  left: var(--sidebar-w);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.view {
  padding: 30px 36px 48px;
}

.view__inner {
  max-width: 1180px;
  margin: 0 auto;
}

/* ------------------------------------------------------------------ 通用 */

.eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--accent);
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 20px;
  border-radius: var(--radius-pill);
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
  transition:
    background var(--dur-fast) var(--ease),
    transform var(--dur-fast) var(--ease);
}

.btn:hover {
  background: var(--bg-hover);
}

.btn--accent {
  background: var(--accent);
  color: var(--accent-ink);
}

.btn--accent:hover {
  background: var(--accent);
  filter: brightness(1.08);
}

.section {
  margin-top: 38px;
}

.section__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.section__head h2 {
  font-size: 18px;
  font-weight: 800;
}

.section__hint {
  font-size: 12px;
  color: var(--text-faint);
}

.section__link {
  font-size: 12px;
  color: var(--text-secondary);
  transition: color var(--dur-fast) var(--ease);
}

.section__link:hover {
  color: var(--text-primary);
}

.hero {
  position: relative;
  overflow: hidden;
  border-radius: 16px;
  min-height: 320px;
  display: flex;
  align-items: flex-end;
  padding: 32px;
  background: var(--bg-surface);
  isolation: isolate;
}

.hero__bg {
  position: absolute;
  inset: -60px;
  z-index: -2;
  background-size: cover;
  background-position: center;
  filter: blur(46px) saturate(1.25) brightness(0.75);
  opacity: 0.6;
}

.hero__scrim {
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    linear-gradient(90deg, rgba(11, 11, 12, 0.94) 0%, rgba(11, 11, 12, 0.72) 48%, rgba(11, 11, 12, 0.28) 100%),
    linear-gradient(0deg, rgba(11, 11, 12, 0.9), transparent 62%);
}

.hero__body {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 28px;
  width: 100%;
}

.hero__cover {
  width: 190px;
  border-radius: 10px;
  box-shadow: var(--shadow-float);
}

.hero__copy {
  min-width: 0;
  padding-bottom: 4px;
}

.hero__title {
  margin-top: 8px;
  font-size: clamp(28px, 4vw, 44px);
  line-height: 1.08;
  font-weight: 800;
  letter-spacing: -0.02em;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.hero__sub {
  margin-top: 10px;
  font-size: 14px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hero__actions {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 22px;
}

.hero__hint {
  font-size: 12px;
  color: var(--text-faint);
}

/* 继续听 */
.continue {
  display: flex;
  align-items: center;
  gap: 14px;
  width: min(100%, 520px);
  padding: 10px;
  border-radius: 10px;
  background: var(--bg-surface);
  text-align: left;
  transition: background var(--dur-fast) var(--ease);
}

.continue:hover {
  background: var(--bg-elevated);
}

.continue__cover {
  width: 58px;
}

.continue__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.continue__text strong {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.continue__text span {
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.continue__go {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-ink);
}

/* 艺人卡片网格 */
.artist-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 18px;
}

.artist {
  text-align: left;
  min-width: 0;
}

.artist__cover {
  width: 100%;
  border-radius: 10px;
  transition: transform var(--dur-base) var(--ease);
}

.artist:hover .artist__cover {
  transform: translateY(-2px);
}

.artist__name {
  display: block;
  margin-top: 10px;
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.artist__sub {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 列表 */
.list-head {
  display: grid;
  grid-template-columns: 24px 40px minmax(0, 1fr) 48px 24px;
  align-items: center;
  gap: 12px;
  height: 34px;
  padding: 0 12px;
  margin-top: 10px;
  border-bottom: 1px solid var(--line);
  font-size: 11px;
  color: var(--text-faint);
}

.list-head__dur {
  text-align: right;
}

.list {
  margin-top: 2px;
}

/* 曲库页 */
.page-head {
  margin-bottom: 22px;
}

.page-title {
  margin-top: 6px;
  font-size: clamp(26px, 3vw, 34px);
  font-weight: 800;
  letter-spacing: -0.02em;
}

.page-sub {
  margin-top: 6px;
  font-size: 13px;
  color: var(--text-secondary);
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 6px;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chip {
  height: 32px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  transition:
    background var(--dur-fast) var(--ease),
    color var(--dur-fast) var(--ease);
}

.chip:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.chip.on {
  background: var(--accent);
  color: var(--accent-ink);
}

.sort__select {
  height: 32px;
  padding: 0 30px 0 12px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--line);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 12px;
  appearance: none;
  background-image: linear-gradient(45deg, transparent 50%, var(--text-secondary) 50%),
    linear-gradient(135deg, var(--text-secondary) 50%, transparent 50%);
  background-position:
    calc(100% - 16px) 14px,
    calc(100% - 11px) 14px;
  background-size: 5px 5px;
  background-repeat: no-repeat;
}

.more {
  display: flex;
  justify-content: center;
  padding: 26px 0 6px;
}

/* 搜索 */
.search {
  position: relative;
  display: flex;
  align-items: center;
  height: 54px;
  padding: 0 18px;
  border-radius: var(--radius-pill);
  background: var(--bg-surface);
  border: 1px solid var(--line);
  transition: border-color var(--dur-fast) var(--ease);
}

.search:focus-within {
  border-color: var(--accent);
}

.search__icon {
  display: grid;
  place-items: center;
  color: var(--text-secondary);
}

.search__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  margin-left: 12px;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font-size: 15px;
  outline: none;
}

.search__input::placeholder {
  color: var(--text-faint);
}

.search__input::-webkit-search-cancel-button {
  display: none;
}

.search__clear {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  color: var(--text-secondary);
}

.search__clear:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.result-meta {
  margin: 18px 4px 4px;
  font-size: 12px;
  color: var(--text-faint);
}

/* 空状态 / 加载 */
.state,
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 220px;
  padding: 32px 16px;
  color: var(--text-secondary);
  text-align: center;
}

.state__sub,
.empty__sub {
  font-size: 12px;
  color: var(--text-faint);
}

.spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.18);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* ------------------------------------------------------------------ 播放器 */

.player {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 50;
  height: var(--player-total);
  display: grid;
  grid-template-columns: minmax(180px, 1fr) minmax(320px, 2fr) minmax(180px, 1fr);
  align-items: center;
  gap: 20px;
  padding: 0 20px env(safe-area-inset-bottom, 0px);
  background: #101012;
  border-top: 1px solid var(--line);
}

.player__left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.player__cover {
  width: 56px;
}

.player__meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.player__title {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.player__artist {
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.player__center {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.ctrl {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  color: var(--text-secondary);
  transition:
    color var(--dur-fast) var(--ease),
    background var(--dur-fast) var(--ease),
    transform var(--dur-fast) var(--ease);
}

.ctrl:hover {
  color: var(--text-primary);
  background: rgba(255, 255, 255, 0.07);
}

.ctrl--play {
  width: 42px;
  height: 42px;
  background: var(--accent);
  color: var(--accent-ink);
}

.ctrl--play:hover {
  color: var(--accent-ink);
  background: var(--accent);
  transform: scale(1.05);
}

.ctrl--lyrics.on {
  color: var(--accent);
}

.progress {
  display: flex;
  align-items: center;
  gap: 10px;
}

.progress__time {
  min-width: 34px;
  font-size: 11px;
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
}

.progress__time:last-child {
  text-align: right;
}

.range {
  flex: 1;
  min-width: 0;
  height: 4px;
  margin: 0;
  background: transparent;
  accent-color: var(--accent);
  cursor: pointer;
}

.range:disabled {
  opacity: 0.4;
  cursor: default;
}

.player__right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 14px;
}

.volume {
  display: flex;
  align-items: center;
  gap: 8px;
}

.range--vol {
  width: 108px;
  flex: none;
}

/* ------------------------------------------------------------------ 歌词 */

.lyrics {
  position: fixed;
  top: 0;
  right: 0;
  bottom: var(--player-total);
  z-index: 60;
  display: flex;
  flex-direction: column;
  width: min(390px, 34vw);
  padding: 24px 22px 0;
  background: #0e0e10;
  border-left: 1px solid var(--line);
  box-shadow: -24px 0 60px rgba(0, 0, 0, 0.45);
}

.lyrics__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.lyrics__head h2 {
  margin-top: 4px;
  font-size: 16px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lyrics__body {
  flex: 1;
  overflow-y: auto;
  padding: 14px 0 32px;
}

.lyric {
  display: block;
  width: 100%;
  padding: 9px 6px;
  border-radius: var(--radius-sm);
  text-align: left;
  font-size: 15px;
  line-height: 1.5;
  color: var(--text-secondary);
  transition: color var(--dur-fast) var(--ease);
}

.lyric:hover {
  color: var(--text-primary);
}

.lyric.on {
  color: var(--accent);
  font-weight: 700;
}

/* ------------------------------------------------------------------ 移动端 */

.tabs {
  display: none;
}

@media (max-width: 860px) {
  .app {
    --player-h: 64px;
    --sidebar-w: 0px;
  }

  .side {
    display: none;
  }

  .topbar {
    position: fixed;
    top: 0;
    right: 0;
    left: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 56px;
    padding: 0 12px;
    background: rgba(11, 11, 12, 0.94);
    border-bottom: 1px solid var(--line);
  }

  .brand--sm {
    padding: 2px 4px;
  }

  .brand--sm .brand__logo {
    width: 30px;
    height: 30px;
  }

  .brand--sm .brand__name {
    font-size: 16px;
  }

  .topbar__btn {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    color: var(--text-secondary);
  }

  .main {
    top: 56px;
    left: 0;
    bottom: calc(var(--player-total) + 56px);
  }

  .view {
    padding: 18px 16px 28px;
  }

  .hero {
    min-height: 0;
    padding: 20px;
    border-radius: 14px;
  }

  .hero__body {
    align-items: center;
    gap: 16px;
  }

  .hero__cover {
    width: 108px;
  }

  .hero__title {
    font-size: 22px;
    -webkit-line-clamp: 2;
  }

  .hero__sub {
    margin-top: 6px;
    font-size: 12px;
  }

  .hero__actions {
    margin-top: 14px;
  }

  .hero__hint {
    display: none;
  }

  .btn {
    height: 38px;
    padding: 0 16px;
    font-size: 13px;
  }

  .section {
    margin-top: 28px;
  }

  .artist-grid {
    grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
    gap: 14px;
  }

  .artist__name {
    font-size: 13px;
  }

  .list-head {
    grid-template-columns: 20px 40px minmax(0, 1fr) 44px;
    gap: 10px;
    padding: 0 8px;
  }

  .list-head > span:last-child {
    display: none;
  }

  .toolbar {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .sort {
    align-self: flex-end;
  }

  .player {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 12px env(safe-area-inset-bottom, 0px);
  }

  .player__left {
    flex: 1;
    min-width: 0;
  }

  .player__cover {
    width: 44px;
  }

  .player__center {
    flex: none;
  }

  .controls {
    gap: 4px;
  }

  .ctrl--mode,
  .ctrl--mute,
  .volume {
    display: none;
  }

  .ctrl--play {
    width: 40px;
    height: 40px;
  }

  .progress {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    gap: 0;
  }

  .progress__time {
    display: none;
  }

  .range {
    height: 3px;
    border-radius: 0;
  }

  .tabs {
    position: fixed;
    right: 0;
    bottom: var(--player-total);
    left: 0;
    z-index: 45;
    display: flex;
    height: 56px;
    background: var(--bg-base);
    border-top: 1px solid var(--line);
  }

  .tabs__item {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    font-size: 10px;
    color: var(--text-secondary);
  }

  .tabs__item.on {
    color: var(--accent);
  }

  .lyrics {
    top: 0;
    bottom: var(--player-total);
    width: 100%;
    padding: 18px 18px 0;
    border-left: 0;
    box-shadow: none;
  }
}

/* ------------------------------------------------------------------ 过渡与浮层 */

.mp-hidden {
  display: none;
}

.toast {
  position: fixed;
  bottom: calc(var(--player-total) + 24px);
  left: 50%;
  z-index: 80;
  transform: translateX(-50%);
  max-width: min(90vw, 420px);
  padding: 10px 18px;
  border-radius: var(--radius-pill);
  background: var(--bg-elevated);
  border: 1px solid var(--line-strong);
  color: var(--text-primary);
  font-size: 13px;
  box-shadow: var(--shadow-float);
  text-align: center;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity var(--dur-base) var(--ease);
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.sheet-enter-active,
.sheet-leave-active {
  transition: transform var(--dur-base) var(--ease);
}

.sheet-enter-from,
.sheet-leave-to {
  transform: translateX(24px);
}

@media (max-width: 860px) {
  .sheet-enter-from,
  .sheet-leave-to {
    transform: translateY(24px);
  }
}
</style>
