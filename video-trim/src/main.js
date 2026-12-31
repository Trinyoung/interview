import './style.css'
import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile } from '@ffmpeg/util'

const app = document.querySelector('#app')

app.innerHTML = `
  <header class="top">
    <h1>视频剪切与拼接</h1>
    <p>可以剪切一段视频，或把多段视频按顺序接成一段。文件只在你的浏览器里处理。</p>
  </header>

  <div class="modes">
    <button type="button" class="primary" id="mode-trim">剪切</button>
    <button type="button" id="mode-concat">拼接</button>
  </div>

  <section class="card" id="picker-card">
    <label class="drop" id="drop">
      <strong>选择或拖入视频</strong>
      <span>支持浏览器能播放的常见格式，例如 MP4、WebM、MOV</span>
      <input id="file" type="file" accept="video/*,.mp4,.webm,.mov,.m4v,.mkv,.ogg" hidden />
    </label>
    <p class="status" id="pick-status"></p>
  </section>

  <section class="card hidden" id="editor">
    <div class="stage" id="stage">
      <video id="player" controls playsinline></video>
      <div class="crop-mask hidden" id="crop-mask"><span>将裁掉</span></div>
    </div>
    <p class="meta" id="meta"></p>

    <div class="crop-box">
      <button type="button" id="crop-toggle">一键去掉顶部状态栏</button>
      <p class="hint">会裁掉画面最上方的一条，录屏状态、时间、电量等系统图标会一起去掉。这条带子里原本的画面内容也会被裁掉，不会补画，也不会改下面的画面。</p>
      <div class="crop-controls hidden" id="crop-controls">
        <label for="crop-range"><span>裁切高度</span><span id="crop-label">0 像素</span></label>
        <input id="crop-range" type="range" min="2" max="2" step="2" value="2" />
        <p class="hint" id="crop-note"></p>
        <button type="button" id="crop-cancel">取消裁切状态栏</button>
      </div>
    </div>

    <div class="range-block">
      <label for="start-range"><span>开始</span><span id="start-label">00:00.000</span></label>
      <input id="start-range" type="range" min="0" max="0" step="0.001" value="0" />
    </div>
    <div class="range-block">
      <label for="end-range"><span>结束</span><span id="end-label">00:00.000</span></label>
      <input id="end-range" type="range" min="0" max="0" step="0.001" value="0" />
    </div>

    <div class="times">
      <div class="field">
        <label for="start-input">开始时间（秒）</label>
        <input id="start-input" type="number" min="0" step="0.001" value="0" />
        <div class="row">
          <button type="button" class="mark-in" id="mark-start">用当前画面作开始</button>
        </div>
      </div>
      <div class="field">
        <label for="end-input">结束时间（秒）</label>
        <input id="end-input" type="number" min="0" step="0.001" value="0" />
        <div class="row">
          <button type="button" class="mark-out" id="mark-end">用当前画面作结束</button>
        </div>
      </div>
    </div>

    <div class="actions">
      <button type="button" class="primary" id="cut">剪切并下载</button>
      <button type="button" id="reset">换一个视频</button>
    </div>
    <div class="progress hidden" id="progress"><i id="bar"></i></div>
    <p class="status" id="status"></p>
    <p class="hint">剪切会按你选的起止时间重新编码，导出为 MP4。切口落在最近的画面帧上，可能和设定时间相差不到一帧。</p>
  </section>

  <section class="card result hidden" id="result">
    <strong>剪切结果</strong>
    <video id="result-player" controls playsinline></video>
    <div class="row">
      <a class="file-btn" id="download" download>下载剪切后的视频</a>
    </div>
  </section>

  <section class="card hidden" id="concat-card">
    <label class="drop" id="concat-drop">
      <strong>选择或拖入多段视频</strong>
      <span>至少两段。可一次选多个，也可分几次加入</span>
      <input id="concat-file" type="file" accept="video/*,.mp4,.webm,.mov,.m4v,.mkv,.ogg" multiple hidden />
    </label>
    <p class="hint">按下面的顺序首尾相接，导出一个 MP4。尺寸或比例不同时，以第一段的画面大小为准，其他段等比缩放，空出的地方补黑边。没有声音的片段会补上同等长度的静音，各段声音按顺序接上，不会叠在一起。没有转场。</p>
    <ol class="clip-list" id="clip-list"></ol>
    <video id="concat-preview" controls playsinline class="hidden"></video>
    <div class="actions">
      <button type="button" class="primary" id="concat-run">拼接并下载</button>
      <button type="button" id="concat-clear">清空列表</button>
    </div>
    <div class="progress hidden" id="concat-progress"><i id="concat-bar"></i></div>
    <p class="status" id="concat-status"></p>
  </section>

  <section class="card result hidden" id="concat-result">
    <strong>拼接结果</strong>
    <video id="concat-result-player" controls playsinline></video>
    <div class="row">
      <a class="file-btn" id="concat-download" download>下载拼接后的视频</a>
    </div>
  </section>
`

const fileInput = document.querySelector('#file')
const drop = document.querySelector('#drop')
const pickStatus = document.querySelector('#pick-status')
const editor = document.querySelector('#editor')
const player = document.querySelector('#player')
const meta = document.querySelector('#meta')
const startRange = document.querySelector('#start-range')
const endRange = document.querySelector('#end-range')
const startInput = document.querySelector('#start-input')
const endInput = document.querySelector('#end-input')
const startLabel = document.querySelector('#start-label')
const endLabel = document.querySelector('#end-label')
const markStart = document.querySelector('#mark-start')
const markEnd = document.querySelector('#mark-end')
const cutBtn = document.querySelector('#cut')
const resetBtn = document.querySelector('#reset')
const statusEl = document.querySelector('#status')
const progress = document.querySelector('#progress')
const bar = document.querySelector('#bar')
const result = document.querySelector('#result')
const resultPlayer = document.querySelector('#result-player')
const download = document.querySelector('#download')
const cropToggle = document.querySelector('#crop-toggle')
const cropControls = document.querySelector('#crop-controls')
const cropRange = document.querySelector('#crop-range')
const cropLabel = document.querySelector('#crop-label')
const cropNote = document.querySelector('#crop-note')
const cropCancel = document.querySelector('#crop-cancel')
const cropMask = document.querySelector('#crop-mask')
const stage = document.querySelector('#stage')

const ffmpeg = new FFmpeg()
let ffmpegReady = false
let sourceFile = null
let sourceUrl = ''
let resultUrl = ''
let duration = 0
let start = 0
let end = 0
let cutting = false
let joining = false
let cropOn = false
let cropPx = 0
let detecting = false

function formatTime(sec) {
  const s = Math.max(0, Number(sec) || 0)
  const m = Math.floor(s / 60)
  const rest = s - m * 60
  return `${String(m).padStart(2, '0')}:${rest.toFixed(3).padStart(6, '0')}`
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

function setStatus(el, text, kind = '') {
  el.textContent = text
  el.className = `status${kind ? ` ${kind}` : ''}`
}

function syncRangeUi() {
  startRange.max = String(duration)
  endRange.max = String(duration)
  startRange.value = String(start)
  endRange.value = String(end)
  startInput.max = String(duration)
  endInput.max = String(duration)
  startInput.value = start.toFixed(3)
  endInput.value = end.toFixed(3)
  startLabel.textContent = formatTime(start)
  endLabel.textContent = formatTime(end)
}

function applyStart(value) {
  start = clamp(Number(value) || 0, 0, Math.max(0, duration - 0.001))
  if (start >= end) end = clamp(start + 0.001, 0, duration)
  syncRangeUi()
}

function applyEnd(value) {
  end = clamp(Number(value) || 0, 0.001, duration)
  if (end <= start) start = clamp(end - 0.001, 0, duration)
  syncRangeUi()
}

function revoke(url) {
  if (url) URL.revokeObjectURL(url)
}

function resetEditor() {
  player.pause()
  player.removeAttribute('src')
  player.load()
  resultPlayer.removeAttribute('src')
  resultPlayer.load()
  revoke(sourceUrl)
  revoke(resultUrl)
  sourceUrl = ''
  resultUrl = ''
  sourceFile = null
  duration = 0
  start = 0
  end = 0
  cropOn = false
  cropPx = 0
  detecting = false
  cropControls.classList.add('hidden')
  cropMask.classList.add('hidden')
  cropToggle.disabled = false
  cropToggle.textContent = '一键去掉顶部状态栏'
  editor.classList.add('hidden')
  result.classList.add('hidden')
  progress.classList.add('hidden')
  setStatus(statusEl, '')
  setStatus(pickStatus, '')
  fileInput.value = ''
}

function extOf(file) {
  const name = file.name || ''
  const i = name.lastIndexOf('.')
  if (i < 0) return 'mp4'
  return name.slice(i + 1).toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4'
}

async function openFile(file) {
  if (!file) return
  resetEditor()
  sourceFile = file

  const looksVideo =
    (file.type && file.type.startsWith('video/')) ||
    /\.(mp4|webm|mov|m4v|mkv|ogg|ogv|avi)$/i.test(file.name || '')

  if (!looksVideo) {
    setStatus(pickStatus, '这不是可识别的视频文件，无法剪切。', 'error')
    sourceFile = null
    return
  }

  sourceUrl = URL.createObjectURL(file)
  player.src = sourceUrl

  try {
    await new Promise((resolve, reject) => {
      const onReady = () => {
        cleanup()
        resolve()
      }
      const onError = () => {
        cleanup()
        reject(new Error('play'))
      }
      const cleanup = () => {
        player.removeEventListener('loadedmetadata', onReady)
        player.removeEventListener('error', onError)
      }
      player.addEventListener('loadedmetadata', onReady)
      player.addEventListener('error', onError)
    })
  } catch {
    revoke(sourceUrl)
    sourceUrl = ''
    sourceFile = null
    player.removeAttribute('src')
    setStatus(pickStatus, '浏览器无法播放这个文件，因此不能剪切。请换用 MP4、WebM 等常见格式。', 'error')
    return
  }

  duration = player.duration
  if (!Number.isFinite(duration) || duration <= 0) {
    revoke(sourceUrl)
    sourceUrl = ''
    sourceFile = null
    setStatus(pickStatus, '读不到这段视频的时长，无法剪切。', 'error')
    return
  }

  start = 0
  end = duration
  meta.textContent = `${file.name} · 时长 ${formatTime(duration)} · ${(file.size / 1024 / 1024).toFixed(2)} MB`
  syncRangeUi()
  editor.classList.remove('hidden')
  setStatus(pickStatus, '')
}

async function ensureFfmpeg(statusTarget = statusEl) {
  if (ffmpegReady) return
  setStatus(statusTarget, '正在加载处理引擎，首次可能需要一点时间…')
  ffmpeg.on('progress', ({ progress: p }) => {
    if (!cutting && !joining) return
    const pct = Math.max(0, Math.min(100, Math.round((p || 0) * 100)))
    if (cutting) {
      bar.style.width = `${pct}%`
      setStatus(statusEl, `正在剪切… ${pct}%`)
    }
    if (joining) {
      concatBar.style.width = `${pct}%`
      setStatus(concatStatus, `正在拼接… ${pct}%`)
    }
  })
  await ffmpeg.load({
    coreURL: new URL('/ffmpeg/ffmpeg-core.js', window.location.origin).href,
    wasmURL: new URL('/ffmpeg/ffmpeg-core.wasm', window.location.origin).href,
  })
  ffmpegReady = true
}

async function cutVideo() {
  if (!sourceFile || cutting) return
  if (!(end > start)) {
    setStatus(statusEl, '结束时间必须晚于开始时间。', 'error')
    return
  }

  cutting = true
  cutBtn.disabled = true
  resetBtn.disabled = true
  cropToggle.disabled = true
  progress.classList.remove('hidden')
  bar.style.width = '0%'
  result.classList.add('hidden')

  const inputName = `input.${extOf(sourceFile)}`
  const outputName = 'output.mp4'

  try {
    await ensureFfmpeg()
    setStatus(statusEl, '正在写入视频…')
    await ffmpeg.writeFile(inputName, await fetchFile(sourceFile))

    const s = start.toFixed(3)
    const e = end.toFixed(3)
    const crop = cropOn ? evenCrop(cropPx, player.videoHeight) : 0
    const cropFilter = crop > 0 ? `,crop=iw:ih-${crop}:0:${crop}` : ''
    const encodeTail = [
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outputName,
    ]
    let code = await ffmpeg.exec([
      '-i',
      inputName,
      '-filter_complex',
      `[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS${cropFilter}[v];[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS[a]`,
      '-map',
      '[v]',
      '-map',
      '[a]',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      ...encodeTail,
    ])
    if (code !== 0) {
      code = await ffmpeg.exec([
        '-i',
        inputName,
        '-vf',
        `trim=start=${s}:end=${e},setpts=PTS-STARTPTS${cropFilter}`,
        '-an',
        ...encodeTail,
      ])
    }

    if (code !== 0) {
      throw new Error('exec')
    }

    const data = await ffmpeg.readFile(outputName)
    if (!data || !data.byteLength) {
      throw new Error('empty')
    }

    revoke(resultUrl)
    const blob = new Blob([data], { type: 'video/mp4' })
    resultUrl = URL.createObjectURL(blob)
    resultPlayer.src = resultUrl
    const base = (sourceFile.name || 'video').replace(/\.[^.]+$/, '')
    download.href = resultUrl
    download.download = `${base}-剪切.mp4`
    result.classList.remove('hidden')
    bar.style.width = '100%'
    setStatus(
      statusEl,
      crop > 0
        ? `已剪出 ${formatTime(start)} 到 ${formatTime(end)} 这一段，并裁掉顶部 ${crop} 像素。`
        : `已剪出 ${formatTime(start)} 到 ${formatTime(end)} 这一段。`,
      'ok',
    )
    download.click()
  } catch {
    setStatus(statusEl, '无法剪切这个文件。请确认它能在浏览器中播放，或换一个常见格式后再试。', 'error')
  } finally {
    try {
      await ffmpeg.deleteFile(inputName)
    } catch {}
    try {
      await ffmpeg.deleteFile(outputName)
    } catch {}
    cutting = false
    cutBtn.disabled = false
    resetBtn.disabled = false
    cropToggle.disabled = false
    progress.classList.add('hidden')
  }
}

function evenCrop(px, height) {
  const max = Math.max(2, Math.floor((height - 2) / 2) * 2)
  let n = Math.round(Number(px) || 0)
  if (n % 2) n += 1
  return clamp(n, 2, max)
}

function defaultCrop(width, height) {
  const portrait = height >= width
  const ratio = portrait ? 0.055 : 0.04
  const minPx = portrait ? 36 : 24
  return evenCrop(Math.max(minPx, Math.round(height * ratio)), height)
}

function syncCropUi() {
  const height = player.videoHeight || 0
  if (!cropOn || !height) {
    cropMask.classList.add('hidden')
    return
  }
  cropPx = evenCrop(cropPx, height)
  cropRange.max = String(evenCrop(Math.floor(height * 0.18), height))
  cropRange.value = String(cropPx)
  cropLabel.textContent = `${cropPx} 像素`
  const boxW = player.clientWidth
  const boxH = player.clientHeight
  const scale = Math.min(boxW / player.videoWidth, boxH / height)
  const dispW = player.videoWidth * scale
  const dispH = height * scale
  const left = (boxW - dispW) / 2
  const top = (boxH - dispH) / 2
  cropMask.style.left = `${left}px`
  cropMask.style.right = 'auto'
  cropMask.style.top = `${top}px`
  cropMask.style.width = `${dispW}px`
  cropMask.style.height = `${Math.max(6, (cropPx / height) * dispH)}px`
  cropMask.classList.remove('hidden')
}

function seekVideo(time) {
  return new Promise((resolve, reject) => {
    if (Math.abs((player.currentTime || 0) - time) < 0.001 && player.readyState >= 2) {
      resolve()
      return
    }
    const onSeeked = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error('seek'))
    }
    const cleanup = () => {
      player.removeEventListener('seeked', onSeeked)
      player.removeEventListener('error', onError)
    }
    player.addEventListener('seeked', onSeeked)
    player.addEventListener('error', onError)
    player.currentTime = time
  })
}

function rowMeans(data, w, h) {
  const means = new Array(h)
  for (let y = 0; y < h; y++) {
    let r = 0
    let g = 0
    let b = 0
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
    }
    means[y] = [r / w, g / w, b / w]
  }
  return means
}

function colorDist(a, b) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
}

function detectBarInFrame(image, w, h) {
  const means = rowMeans(image.data, w, h)
  const maxY = Math.min(h - 3, Math.floor(h * 0.16))
  const minY = Math.max(3, Math.floor(h * 0.025))
  const diffs = []
  for (let y = 1; y <= maxY; y++) diffs[y] = colorDist(means[y], means[y - 1])
  let bestY = 0
  let best = 0
  let sum = 0
  let count = 0
  for (let y = minY; y <= maxY; y++) {
    sum += diffs[y]
    count += 1
    if (diffs[y] > best) {
      best = diffs[y]
      bestY = y
    }
  }
  const avg = count ? sum / count : 0
  const certain = bestY > 0 && best >= 18 && best >= avg * 1.8
  return { y: bestY, certain }
}

async function detectStatusBar() {
  const width = player.videoWidth
  const height = player.videoHeight
  const fallback = defaultCrop(width, height)
  if (!width || !height) return { px: fallback, certain: false }

  const sampleW = Math.min(width, 320)
  const sampleH = Math.max(8, Math.round((height * sampleW) / width))
  const canvas = document.createElement('canvas')
  canvas.width = sampleW
  canvas.height = sampleH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const saved = player.currentTime
  const stamps = [0.05, duration * 0.35, duration * 0.7].map((t) =>
    clamp(t, 0, Math.max(0, duration - 0.05)),
  )
  const found = []
  try {
    player.pause()
    for (const t of stamps) {
      await seekVideo(t)
      ctx.drawImage(player, 0, 0, sampleW, sampleH)
      const hit = detectBarInFrame(ctx.getImageData(0, 0, sampleW, sampleH), sampleW, sampleH)
      if (hit.certain) found.push(Math.round((hit.y * height) / sampleH))
    }
  } catch {
    found.length = 0
  } finally {
    try {
      await seekVideo(saved)
    } catch {}
  }

  if (found.length >= 2) {
    found.sort((a, b) => a - b)
    const mid = found[Math.floor(found.length / 2)]
    const spread = found[found.length - 1] - found[0]
    if (spread <= Math.max(8, height * 0.015) && mid >= height * 0.02 && mid <= height * 0.14) {
      return { px: evenCrop(mid + 2, height), certain: true }
    }
  }
  return { px: fallback, certain: false }
}

async function enableCrop() {
  if (!sourceFile || cutting || detecting) return
  detecting = true
  cropToggle.disabled = true
  cutBtn.disabled = true
  setStatus(statusEl, '正在查看顶部状态栏…')
  const resultDetect = await detectStatusBar()
  cropOn = true
  cropPx = resultDetect.px
  cropControls.classList.remove('hidden')
  cropToggle.textContent = '已选择裁掉顶部状态栏'
  cropNote.textContent = resultDetect.certain
    ? `已按画面判断裁掉顶部 ${cropPx} 像素。请先看上方标出的范围，确认后再导出。`
    : `未能确定状态栏高度，已按常见高度裁掉顶部 ${cropPx} 像素。请先看上方标出的范围，确认后再导出。`
  syncCropUi()
  detecting = false
  cropToggle.disabled = false
  cutBtn.disabled = false
  setStatus(statusEl, '')
}

function disableCrop() {
  cropOn = false
  cropPx = 0
  cropControls.classList.add('hidden')
  cropMask.classList.add('hidden')
  cropToggle.textContent = '一键去掉顶部状态栏'
}

fileInput.addEventListener('change', () => openFile(fileInput.files?.[0]))

drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('drag')
})
drop.addEventListener('dragleave', () => drop.classList.remove('drag'))
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('drag')
  openFile(e.dataTransfer?.files?.[0])
})

startRange.addEventListener('input', () => applyStart(startRange.value))
endRange.addEventListener('input', () => applyEnd(endRange.value))
startInput.addEventListener('change', () => applyStart(startInput.value))
endInput.addEventListener('change', () => applyEnd(endInput.value))

markStart.addEventListener('click', () => {
  applyStart(player.currentTime)
  player.currentTime = start
})
markEnd.addEventListener('click', () => {
  applyEnd(player.currentTime)
  player.currentTime = end
})

startRange.addEventListener('change', () => {
  player.currentTime = start
})
endRange.addEventListener('change', () => {
  player.currentTime = Math.max(0, end - 0.04)
})

cutBtn.addEventListener('click', () => cutVideo())
resetBtn.addEventListener('click', () => resetEditor())
cropToggle.addEventListener('click', () => enableCrop())
cropCancel.addEventListener('click', () => disableCrop())
cropRange.addEventListener('input', () => {
  cropPx = Number(cropRange.value)
  syncCropUi()
})
player.addEventListener('loadeddata', () => syncCropUi())
window.addEventListener('resize', () => syncCropUi())

const modeTrim = document.querySelector('#mode-trim')
const modeConcat = document.querySelector('#mode-concat')
const pickerCard = document.querySelector('#picker-card')
const concatCard = document.querySelector('#concat-card')
const concatDrop = document.querySelector('#concat-drop')
const concatFile = document.querySelector('#concat-file')
const clipList = document.querySelector('#clip-list')
const concatPreview = document.querySelector('#concat-preview')
const concatRun = document.querySelector('#concat-run')
const concatClear = document.querySelector('#concat-clear')
const concatStatus = document.querySelector('#concat-status')
const concatProgress = document.querySelector('#concat-progress')
const concatBar = document.querySelector('#concat-bar')
const concatResult = document.querySelector('#concat-result')
const concatResultPlayer = document.querySelector('#concat-result-player')
const concatDownload = document.querySelector('#concat-download')

const clips = []
let concatPreviewUrl = ''
let concatResultUrl = ''
let selectedClip = -1

function evenSize(n) {
  const v = Math.max(2, Math.round(Number(n) || 0))
  return v % 2 ? v - 1 : v
}

function looksLikeVideo(file) {
  return (
    (file.type && file.type.startsWith('video/')) ||
    /\.(mp4|webm|mov|m4v|mkv|ogg|ogv|avi)$/i.test(file.name || '')
  )
}

function probeClip(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    const done = (fn) => {
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      fn()
    }
    video.addEventListener('loadedmetadata', () => {
      const duration = video.duration
      const width = video.videoWidth
      const height = video.videoHeight
      if (!Number.isFinite(duration) || duration <= 0 || !width || !height) {
        done(() => reject(new Error('meta')))
        return
      }
      done(() => resolve({ duration, width, height }))
    })
    video.addEventListener('error', () => done(() => reject(new Error('play'))))
    video.src = url
  })
}

function setMode(mode) {
  const concat = mode === 'concat'
  modeTrim.classList.toggle('primary', !concat)
  modeConcat.classList.toggle('primary', concat)
  pickerCard.classList.toggle('hidden', concat)
  concatCard.classList.toggle('hidden', !concat)
  if (concat) {
    editor.classList.add('hidden')
    result.classList.add('hidden')
    player.pause()
  } else {
    concatResult.classList.add('hidden')
    concatPreview.pause()
    if (sourceFile) editor.classList.remove('hidden')
  }
}

function renderClips() {
  clipList.innerHTML = clips
    .map(
      (clip, i) => `
      <li>
        <span class="clip-index">${i + 1}</span>
        <span class="clip-name">${escapeHtml(clip.file.name)}</span>
        <span class="clip-meta">${clip.width}×${clip.height} · ${formatTime(clip.duration)}</span>
        <div class="clip-actions">
          <button type="button" data-act="preview" data-i="${i}">预览</button>
          <button type="button" data-act="up" data-i="${i}" ${i === 0 ? 'disabled' : ''}>上移</button>
          <button type="button" data-act="down" data-i="${i}" ${i === clips.length - 1 ? 'disabled' : ''}>下移</button>
          <button type="button" data-act="remove" data-i="${i}">移除</button>
        </div>
      </li>`,
    )
    .join('')
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function previewClip(index) {
  const clip = clips[index]
  if (!clip) return
  selectedClip = index
  revoke(concatPreviewUrl)
  concatPreviewUrl = URL.createObjectURL(clip.file)
  concatPreview.src = concatPreviewUrl
  concatPreview.classList.remove('hidden')
  concatPreview.addEventListener(
    'loadeddata',
    () => {
      concatPreview.currentTime = 0.05
    },
    { once: true },
  )
}

function clearConcatResult() {
  concatResultPlayer.removeAttribute('src')
  concatResultPlayer.load()
  revoke(concatResultUrl)
  concatResultUrl = ''
  concatResult.classList.add('hidden')
}

async function addConcatFiles(fileList) {
  const files = [...(fileList || [])]
  if (!files.length) return
  const errors = []
  for (const file of files) {
    if (!looksLikeVideo(file)) {
      errors.push(`${file.name} 不是可识别的视频文件，无法拼接。`)
      continue
    }
    try {
      const info = await probeClip(file)
      clips.push({ file, ...info })
    } catch {
      errors.push(`${file.name} 浏览器无法播放，因此不能拼接。`)
    }
  }
  renderClips()
  if (clips.length && selectedClip < 0) previewClip(0)
  if (errors.length) setStatus(concatStatus, errors.join(' '), 'error')
  else setStatus(concatStatus, clips.length < 2 ? '请至少加入两段视频。' : '')
  concatFile.value = ''
}

function moveClip(index, dir) {
  const next = index + dir
  if (next < 0 || next >= clips.length) return
  const [clip] = clips.splice(index, 1)
  clips.splice(next, 0, clip)
  if (selectedClip === index) selectedClip = next
  else if (selectedClip === next) selectedClip = index
  renderClips()
}

async function clipHasAudio(name) {
  const probeName = `${name}.txt`
  try {
    await ffmpeg.ffprobe([
      '-v',
      'error',
      '-select_streams',
      'a:0',
      '-show_entries',
      'stream=codec_type',
      '-of',
      'csv=p=0',
      name,
      '-o',
      probeName,
    ])
    const text = String(await ffmpeg.readFile(probeName, 'utf8') || '')
    return text.includes('audio')
  } catch {
    return false
  } finally {
    try {
      await ffmpeg.deleteFile(probeName)
    } catch {}
  }
}

async function joinClips() {
  if (joining || cutting) return
  if (clips.length < 2) {
    setStatus(concatStatus, '请至少加入两段视频后再拼接。', 'error')
    return
  }

  joining = true
  concatRun.disabled = true
  concatClear.disabled = true
  concatProgress.classList.remove('hidden')
  concatBar.style.width = '0%'
  clearConcatResult()

  const names = []
  try {
    await ensureFfmpeg(concatStatus)
    const width = evenSize(clips[0].width)
    const height = evenSize(clips[0].height)
    const audioFlags = []

    for (let i = 0; i < clips.length; i++) {
      const name = `join${i}.${extOf(clips[i].file)}`
      names.push(name)
      setStatus(concatStatus, `正在读取第 ${i + 1} 段…`)
      await ffmpeg.writeFile(name, await fetchFile(clips[i].file))
      audioFlags.push(await clipHasAudio(name))
    }

    const anyAudio = audioFlags.some(Boolean)
    const filters = []
    const maps = []
    for (let i = 0; i < clips.length; i++) {
      filters.push(
        `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p,setpts=PTS-STARTPTS[v${i}]`,
      )
      if (anyAudio) {
        if (audioFlags[i]) {
          filters.push(
            `[${i}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,asetpts=PTS-STARTPTS[a${i}]`,
          )
        } else {
          filters.push(
            `anullsrc=channel_layout=stereo:sample_rate=44100,atrim=duration=${clips[i].duration.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`,
          )
        }
        maps.push(`[v${i}][a${i}]`)
      } else {
        maps.push(`[v${i}]`)
      }
    }
    filters.push(
      `${maps.join('')}concat=n=${clips.length}:v=1:a=${anyAudio ? 1 : 0}[v]${anyAudio ? '[a]' : ''}`,
    )

    const args = []
    for (const name of names) args.push('-i', name)
    args.push('-filter_complex', filters.join(';'), '-map', '[v]')
    if (anyAudio) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '160k')
    else args.push('-an')
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      'joined.mp4',
    )

    setStatus(concatStatus, '正在拼接…')
    const code = await ffmpeg.exec(args)
    if (code !== 0) throw new Error('exec')
    const data = await ffmpeg.readFile('joined.mp4')
    if (!data || !data.byteLength) throw new Error('empty')

    revoke(concatResultUrl)
    concatResultUrl = URL.createObjectURL(new Blob([data], { type: 'video/mp4' }))
    concatResultPlayer.src = concatResultUrl
    concatResultPlayer.addEventListener(
      'loadeddata',
      () => {
        concatResultPlayer.currentTime = 0.05
      },
      { once: true },
    )
    concatDownload.href = concatResultUrl
    concatDownload.download = '拼接.mp4'
    concatResult.classList.remove('hidden')
    concatBar.style.width = '100%'
    setStatus(concatStatus, `已按当前顺序拼成 ${clips.length} 段，导出尺寸 ${width}×${height}。`, 'ok')
    concatDownload.click()
  } catch {
    setStatus(concatStatus, '无法拼接这些文件。请确认每段都能在浏览器中播放，或换用常见格式后再试。', 'error')
  } finally {
    for (const name of names) {
      try {
        await ffmpeg.deleteFile(name)
      } catch {}
    }
    try {
      await ffmpeg.deleteFile('joined.mp4')
    } catch {}
    joining = false
    concatRun.disabled = false
    concatClear.disabled = false
    concatProgress.classList.add('hidden')
  }
}

modeTrim.addEventListener('click', () => setMode('trim'))
modeConcat.addEventListener('click', () => setMode('concat'))
concatFile.addEventListener('change', () => addConcatFiles(concatFile.files))
concatDrop.addEventListener('dragover', (e) => {
  e.preventDefault()
  concatDrop.classList.add('drag')
})
concatDrop.addEventListener('dragleave', () => concatDrop.classList.remove('drag'))
concatDrop.addEventListener('drop', (e) => {
  e.preventDefault()
  concatDrop.classList.remove('drag')
  addConcatFiles(e.dataTransfer?.files)
})
clipList.addEventListener('click', (e) => {
  const btn = e.target.closest('button')
  if (!btn) return
  const i = Number(btn.dataset.i)
  if (btn.dataset.act === 'preview') previewClip(i)
  if (btn.dataset.act === 'up') moveClip(i, -1)
  if (btn.dataset.act === 'down') moveClip(i, 1)
  if (btn.dataset.act === 'remove') {
    clips.splice(i, 1)
    if (selectedClip === i) {
      selectedClip = -1
      concatPreview.classList.add('hidden')
      concatPreview.removeAttribute('src')
    } else if (selectedClip > i) selectedClip -= 1
    renderClips()
  }
})
concatRun.addEventListener('click', () => joinClips())
concatClear.addEventListener('click', () => {
  clips.length = 0
  selectedClip = -1
  renderClips()
  concatPreview.classList.add('hidden')
  concatPreview.removeAttribute('src')
  revoke(concatPreviewUrl)
  concatPreviewUrl = ''
  clearConcatResult()
  setStatus(concatStatus, '')
})
