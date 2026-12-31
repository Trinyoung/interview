import './style.css'
import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile } from '@ffmpeg/util'

const app = document.querySelector('#app')

app.innerHTML = `
  <header class="top">
    <h1>视频剪切</h1>
    <p>打开一段视频，设定开始和结束时间，导出这一段。文件只在你的浏览器里处理。</p>
  </header>

  <section class="card" id="picker-card">
    <label class="drop" id="drop">
      <strong>选择或拖入视频</strong>
      <span>支持浏览器能播放的常见格式，例如 MP4、WebM、MOV</span>
      <input id="file" type="file" accept="video/*,.mp4,.webm,.mov,.m4v,.mkv,.ogg" hidden />
    </label>
    <p class="status" id="pick-status"></p>
  </section>

  <section class="card hidden" id="editor">
    <video id="player" controls playsinline></video>
    <p class="meta" id="meta"></p>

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

const ffmpeg = new FFmpeg()
let ffmpegReady = false
let sourceFile = null
let sourceUrl = ''
let resultUrl = ''
let duration = 0
let start = 0
let end = 0
let cutting = false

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

async function ensureFfmpeg() {
  if (ffmpegReady) return
  setStatus(statusEl, '正在加载剪切引擎，首次可能需要一点时间…')
  ffmpeg.on('progress', ({ progress: p }) => {
    if (!cutting) return
    const pct = Math.max(0, Math.min(100, Math.round((p || 0) * 100)))
    bar.style.width = `${pct}%`
    setStatus(statusEl, `正在剪切… ${pct}%`)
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
      `[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS[v];[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS[a]`,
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
        `trim=start=${s}:end=${e},setpts=PTS-STARTPTS`,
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
    setStatus(statusEl, `已剪出 ${formatTime(start)} 到 ${formatTime(end)} 这一段。`, 'ok')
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
    progress.classList.add('hidden')
  }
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
