import './style.css'
import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile } from '@ffmpeg/util'

const app = document.querySelector('#app')

app.innerHTML = `
  <header class="top">
    <h1>视频剪切与拼接</h1>
    <p>把视频拖到页面上，或用按钮选择。可以给每段设定开始和结束时间，调整顺序，再按顺序接成一段下载。文件只在你的浏览器里处理。</p>
  </header>

  <section class="card" id="picker-card">
    <label class="drop" id="drop">
      <strong>拖入或选择视频</strong>
      <span>可一次放入多个。支持浏览器能播放的常见格式，例如 MP4、WebM、MOV</span>
      <input id="file" type="file" accept="video/*,.mp4,.webm,.mov,.m4v,.mkv,.ogg" multiple hidden />
    </label>
    <p class="status" id="pick-status"></p>
  </section>

  <section class="card hidden" id="workspace">
    <ol class="clip-list" id="clip-list"></ol>
    <p class="hint">点选一段后，可设定它的开始和结束时间。拼接时按上面的顺序，只使用每段选定的区间。</p>

    <div class="stage" id="stage">
      <video id="player" controls playsinline></video>
      <div class="crop-mask hidden" id="crop-mask"><span>将裁掉</span></div>
    </div>
    <p class="meta" id="meta"></p>

    <div class="crop-box">
      <button type="button" id="crop-toggle">一键去掉顶部状态栏</button>
      <p class="hint">会裁掉当前这段画面最上方的一条，录屏状态、时间、电量等系统图标会一起去掉。这条带子里原本的画面内容也会被裁掉，不会补画，也不会改下面的画面。</p>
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

    <p class="hint">拼接时，尺寸或比例不同的片段会以第一段裁切后的画面大小为准，其他段等比缩放，空出的地方补黑边。没有声音的片段会补上同等长度的静音，各段声音按顺序接上，不会叠在一起。没有转场。</p>
    <div class="actions">
      <button type="button" id="cut">剪切当前片段并下载</button>
      <button type="button" class="primary" id="join">按顺序拼接并下载</button>
      <button type="button" id="clear">清空列表</button>
    </div>
    <div class="progress hidden" id="progress"><i id="bar"></i></div>
    <p class="status" id="status"></p>
    <p class="hint">导出为 MP4。切口落在最近的画面帧上，可能和设定时间相差不到一帧。</p>
  </section>

  <section class="card result hidden" id="result">
    <strong id="result-title">导出结果</strong>
    <video id="result-player" controls playsinline></video>
    <div class="row">
      <a class="file-btn" id="download" download>下载视频</a>
    </div>
  </section>
`

const fileInput = document.querySelector('#file')
const drop = document.querySelector('#drop')
const pickStatus = document.querySelector('#pick-status')
const workspace = document.querySelector('#workspace')
const clipList = document.querySelector('#clip-list')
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
const joinBtn = document.querySelector('#join')
const clearBtn = document.querySelector('#clear')
const statusEl = document.querySelector('#status')
const progress = document.querySelector('#progress')
const bar = document.querySelector('#bar')
const result = document.querySelector('#result')
const resultTitle = document.querySelector('#result-title')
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
let clips = []
let selected = -1
let sourceUrl = ''
let resultUrl = ''
let busy = false
let dragDepth = 0

function current() {
  return clips[selected] || null
}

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

function revoke(url) {
  if (url) URL.revokeObjectURL(url)
}

function extOf(file) {
  const name = file.name || ''
  const i = name.lastIndexOf('.')
  if (i < 0) return 'mp4'
  return name.slice(i + 1).toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4'
}

function looksLikeVideo(file) {
  return (
    (file.type && file.type.startsWith('video/')) ||
    /\.(mp4|webm|mov|m4v|mkv|ogg|ogv|avi)$/i.test(file.name || '')
  )
}

function evenSize(n) {
  const v = Math.max(2, Math.round(Number(n) || 0))
  return v % 2 ? v - 1 : v
}

function evenCrop(px, height) {
  const max = Math.max(2, Math.floor((height - 2) / 2) * 2)
  let n = Math.round(Number(px) || 0)
  if (n % 2) n += 1
  return clamp(n, 2, max)
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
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

function syncRangeUi() {
  const clip = current()
  if (!clip) return
  startRange.max = String(clip.duration)
  endRange.max = String(clip.duration)
  startRange.value = String(clip.start)
  endRange.value = String(clip.end)
  startInput.max = String(clip.duration)
  endInput.max = String(clip.duration)
  startInput.value = clip.start.toFixed(3)
  endInput.value = clip.end.toFixed(3)
  startLabel.textContent = formatTime(clip.start)
  endLabel.textContent = formatTime(clip.end)
}

function renderClips() {
  clipList.innerHTML = clips
    .map((clip, i) => {
      const crop = clip.cropOn ? ` · 已裁顶部 ${clip.cropPx} 像素` : ''
      return `
      <li class="${i === selected ? 'selected' : ''}">
        <span class="clip-index">${i + 1}</span>
        <span class="clip-name">${escapeHtml(clip.file.name)}</span>
        <span class="clip-meta">${clip.width}×${clip.height} · 保留 ${formatTime(clip.start)} 到 ${formatTime(clip.end)}${crop}</span>
        <div class="clip-actions">
          <button type="button" data-act="select" data-i="${i}">编辑</button>
          <button type="button" data-act="up" data-i="${i}" ${i === 0 ? 'disabled' : ''}>上移</button>
          <button type="button" data-act="down" data-i="${i}" ${i === clips.length - 1 ? 'disabled' : ''}>下移</button>
          <button type="button" data-act="remove" data-i="${i}">移除</button>
        </div>
      </li>`
    })
    .join('')
}

function syncCropUi() {
  const clip = current()
  if (!clip || !clip.cropOn || !player.videoHeight) {
    cropMask.classList.add('hidden')
    cropControls.classList.add('hidden')
    cropToggle.textContent = '一键去掉顶部状态栏'
    return
  }
  clip.cropPx = evenCrop(clip.cropPx, player.videoHeight)
  cropRange.max = String(evenCrop(Math.floor(player.videoHeight * 0.18), player.videoHeight))
  cropRange.value = String(clip.cropPx)
  cropLabel.textContent = `${clip.cropPx} 像素`
  cropNote.textContent = clip.cropNote || ''
  cropControls.classList.remove('hidden')
  cropToggle.textContent = '已选择裁掉顶部状态栏'
  const boxW = player.clientWidth
  const boxH = player.clientHeight
  const scale = Math.min(boxW / player.videoWidth, boxH / player.videoHeight)
  const dispW = player.videoWidth * scale
  const dispH = player.videoHeight * scale
  cropMask.style.left = `${(boxW - dispW) / 2}px`
  cropMask.style.top = `${(boxH - dispH) / 2}px`
  cropMask.style.width = `${dispW}px`
  cropMask.style.height = `${Math.max(6, (clip.cropPx / player.videoHeight) * dispH)}px`
  cropMask.classList.remove('hidden')
}

function clearResult() {
  resultPlayer.removeAttribute('src')
  resultPlayer.load()
  revoke(resultUrl)
  resultUrl = ''
  result.classList.add('hidden')
}

async function selectClip(index) {
  const clip = clips[index]
  if (!clip) return
  selected = index
  player.pause()
  revoke(sourceUrl)
  sourceUrl = URL.createObjectURL(clip.file)
  player.src = sourceUrl
  meta.textContent = `${clip.file.name} · 时长 ${formatTime(clip.duration)} · ${(clip.file.size / 1024 / 1024).toFixed(2)} MB`
  syncRangeUi()
  renderClips()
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
        player.removeEventListener('loadeddata', onReady)
        player.removeEventListener('error', onError)
      }
      player.addEventListener('loadeddata', onReady)
      player.addEventListener('error', onError)
    })
    player.currentTime = Math.min(clip.start, Math.max(0, clip.duration - 0.05))
  } catch {
    setStatus(statusEl, '这一段现在无法预览。', 'error')
  }
  syncCropUi()
}

async function addFiles(fileList) {
  const files = [...(fileList || [])]
  if (!files.length || busy) return
  const errors = []
  const startCount = clips.length
  for (const file of files) {
    if (!looksLikeVideo(file)) {
      errors.push(`${file.name} 不是可识别的视频文件。`)
      continue
    }
    try {
      const info = await probeClip(file)
      clips.push({
        file,
        ...info,
        start: 0,
        end: info.duration,
        cropOn: false,
        cropPx: 0,
        cropNote: '',
      })
    } catch {
      errors.push(`${file.name} 浏览器无法播放，因此不能使用。`)
    }
  }
  fileInput.value = ''
  if (clips.length) {
    workspace.classList.remove('hidden')
    if (selected < 0 || clips.length > startCount) await selectClip(startCount < clips.length ? startCount : selected)
    else renderClips()
  }
  if (errors.length) setStatus(pickStatus, errors.join(' '), 'error')
  else setStatus(pickStatus, '')
}

function applyStart(value) {
  const clip = current()
  if (!clip) return
  clip.start = clamp(Number(value) || 0, 0, Math.max(0, clip.duration - 0.001))
  if (clip.start >= clip.end) clip.end = clamp(clip.start + 0.001, 0, clip.duration)
  syncRangeUi()
  renderClips()
}

function applyEnd(value) {
  const clip = current()
  if (!clip) return
  clip.end = clamp(Number(value) || 0, 0.001, clip.duration)
  if (clip.end <= clip.start) clip.start = clamp(clip.end - 0.001, 0, clip.duration)
  syncRangeUi()
  renderClips()
}

function clearAll() {
  player.pause()
  player.removeAttribute('src')
  player.load()
  revoke(sourceUrl)
  sourceUrl = ''
  clips = []
  selected = -1
  workspace.classList.add('hidden')
  cropMask.classList.add('hidden')
  cropControls.classList.add('hidden')
  clearResult()
  setStatus(statusEl, '')
  setStatus(pickStatus, '')
  fileInput.value = ''
}

async function ensureFfmpeg() {
  if (ffmpegReady) return
  setStatus(statusEl, '正在加载处理引擎，首次可能需要一点时间…')
  ffmpeg.on('progress', ({ progress: p }) => {
    if (!busy) return
    const pct = Math.max(0, Math.min(100, Math.round((p || 0) * 100)))
    bar.style.width = `${pct}%`
    setStatus(statusEl, `正在处理… ${pct}%`)
  })
  await ffmpeg.load({
    coreURL: new URL('/ffmpeg/ffmpeg-core.js', window.location.origin).href,
    wasmURL: new URL('/ffmpeg/ffmpeg-core.wasm', window.location.origin).href,
  })
  ffmpegReady = true
}

function videoFilters(clip, extra = '') {
  const s = clip.start.toFixed(3)
  const e = clip.end.toFixed(3)
  const crop = clip.cropOn ? evenCrop(clip.cropPx, clip.height) : 0
  const cropFilter = crop > 0 ? `,crop=iw:ih-${crop}:0:${crop}` : ''
  return `trim=start=${s}:end=${e},setpts=PTS-STARTPTS${cropFilter}${extra}`
}

async function showResult(data, filename, title, message) {
  clearResult()
  resultUrl = URL.createObjectURL(new Blob([data], { type: 'video/mp4' }))
  resultPlayer.src = resultUrl
  resultPlayer.addEventListener(
    'loadeddata',
    () => {
      resultPlayer.currentTime = 0.05
    },
    { once: true },
  )
  download.href = resultUrl
  download.download = filename
  resultTitle.textContent = title
  result.classList.remove('hidden')
  bar.style.width = '100%'
  setStatus(statusEl, message, 'ok')
  download.click()
}

async function cutCurrent() {
  const clip = current()
  if (!clip || busy) return
  if (!(clip.end > clip.start)) {
    setStatus(statusEl, '结束时间必须晚于开始时间。', 'error')
    return
  }
  busy = true
  cutBtn.disabled = true
  joinBtn.disabled = true
  progress.classList.remove('hidden')
  bar.style.width = '0%'
  const inputName = `input.${extOf(clip.file)}`
  const outputName = 'output.mp4'
  try {
    await ensureFfmpeg()
    setStatus(statusEl, '正在写入视频…')
    await ffmpeg.writeFile(inputName, await fetchFile(clip.file))
    const vf = videoFilters(clip)
    const s = clip.start.toFixed(3)
    const e = clip.end.toFixed(3)
    let code = await ffmpeg.exec([
      '-i',
      inputName,
      '-filter_complex',
      `[0:v]${vf}[v];[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS[a]`,
      '-map',
      '[v]',
      '-map',
      '[a]',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      outputName,
    ])
    if (code !== 0) {
      code = await ffmpeg.exec([
        '-i',
        inputName,
        '-vf',
        vf,
        '-an',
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
      ])
    }
    if (code !== 0) throw new Error('exec')
    const data = await ffmpeg.readFile(outputName)
    if (!data || !data.byteLength) throw new Error('empty')
    const base = (clip.file.name || 'video').replace(/\.[^.]+$/, '')
    await showResult(data, `${base}-剪切.mp4`, '剪切结果', `已剪出 ${formatTime(clip.start)} 到 ${formatTime(clip.end)} 这一段。`)
  } catch {
    setStatus(statusEl, '无法剪切这个文件。请确认它能在浏览器中播放，或换一个常见格式后再试。', 'error')
  } finally {
    try {
      await ffmpeg.deleteFile(inputName)
    } catch {}
    try {
      await ffmpeg.deleteFile(outputName)
    } catch {}
    busy = false
    cutBtn.disabled = false
    joinBtn.disabled = false
    progress.classList.add('hidden')
  }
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
    const text = String((await ffmpeg.readFile(probeName, 'utf8')) || '')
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
  if (busy) return
  if (clips.length < 2) {
    setStatus(statusEl, '请至少加入两段视频后再拼接。', 'error')
    return
  }
  busy = true
  cutBtn.disabled = true
  joinBtn.disabled = true
  progress.classList.remove('hidden')
  bar.style.width = '0%'
  clearResult()
  const names = []
  try {
    await ensureFfmpeg()
    const first = clips[0]
    const firstCrop = first.cropOn ? evenCrop(first.cropPx, first.height) : 0
    const width = evenSize(first.width)
    const height = evenSize(first.height - firstCrop)
    const audioFlags = []
    for (let i = 0; i < clips.length; i++) {
      const name = `join${i}.${extOf(clips[i].file)}`
      names.push(name)
      setStatus(statusEl, `正在读取第 ${i + 1} 段…`)
      await ffmpeg.writeFile(name, await fetchFile(clips[i].file))
      audioFlags.push(await clipHasAudio(name))
    }
    const anyAudio = audioFlags.some(Boolean)
    const filters = []
    const maps = []
    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i]
      const kept = Math.max(0.001, clip.end - clip.start)
      filters.push(
        `[${i}:v]${videoFilters(clip, `,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p`)}[v${i}]`,
      )
      if (anyAudio) {
        if (audioFlags[i]) {
          filters.push(
            `[${i}:a]atrim=start=${clip.start.toFixed(3)}:end=${clip.end.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[a${i}]`,
          )
        } else {
          filters.push(
            `anullsrc=channel_layout=stereo:sample_rate=44100,atrim=duration=${kept.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`,
          )
        }
        maps.push(`[v${i}][a${i}]`)
      } else {
        maps.push(`[v${i}]`)
      }
    }
    filters.push(`${maps.join('')}concat=n=${clips.length}:v=1:a=${anyAudio ? 1 : 0}[v]${anyAudio ? '[a]' : ''}`)
    const args = []
    for (const name of names) args.push('-i', name)
    args.push('-filter_complex', filters.join(';'), '-map', '[v]')
    if (anyAudio) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '160k')
    else args.push('-an')
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'joined.mp4')
    setStatus(statusEl, '正在拼接…')
    const code = await ffmpeg.exec(args)
    if (code !== 0) throw new Error('exec')
    const data = await ffmpeg.readFile('joined.mp4')
    if (!data || !data.byteLength) throw new Error('empty')
    await showResult(data, '拼接.mp4', '拼接结果', `已按当前顺序拼成 ${clips.length} 段，导出尺寸 ${width}×${height}。`)
  } catch {
    setStatus(statusEl, '无法拼接这些文件。请确认每段都能在浏览器中播放，或换用常见格式后再试。', 'error')
  } finally {
    for (const name of names) {
      try {
        await ffmpeg.deleteFile(name)
      } catch {}
    }
    try {
      await ffmpeg.deleteFile('joined.mp4')
    } catch {}
    busy = false
    cutBtn.disabled = false
    joinBtn.disabled = false
    progress.classList.add('hidden')
  }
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

function defaultCrop(width, height) {
  const portrait = height >= width
  return evenCrop(Math.max(portrait ? 36 : 24, Math.round(height * (portrait ? 0.055 : 0.04))), height)
}

async function detectStatusBar(clip) {
  const width = player.videoWidth || clip.width
  const height = player.videoHeight || clip.height
  const fallback = defaultCrop(width, height)
  if (!width || !height) return { px: fallback, certain: false }
  const sampleW = Math.min(width, 320)
  const sampleH = Math.max(8, Math.round((height * sampleW) / width))
  const canvas = document.createElement('canvas')
  canvas.width = sampleW
  canvas.height = sampleH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const saved = player.currentTime
  const stamps = [clip.start + 0.05, (clip.start + clip.end) / 2, Math.max(clip.start, clip.end - 0.08)].map((t) =>
    clamp(t, 0, Math.max(0, clip.duration - 0.05)),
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
  const clip = current()
  if (!clip || busy) return
  cropToggle.disabled = true
  setStatus(statusEl, '正在查看顶部状态栏…')
  const detected = await detectStatusBar(clip)
  clip.cropOn = true
  clip.cropPx = detected.px
  clip.cropNote = detected.certain
    ? `已按画面判断裁掉顶部 ${clip.cropPx} 像素。请先看上方标出的范围，确认后再导出。`
    : `未能确定状态栏高度，已按常见高度裁掉顶部 ${clip.cropPx} 像素。请先看上方标出的范围，确认后再导出。`
  syncCropUi()
  renderClips()
  cropToggle.disabled = false
  setStatus(statusEl, '')
}

function disableCrop() {
  const clip = current()
  if (!clip) return
  clip.cropOn = false
  clip.cropPx = 0
  clip.cropNote = ''
  syncCropUi()
  renderClips()
}

function moveClip(index, dir) {
  const next = index + dir
  if (next < 0 || next >= clips.length) return
  const [clip] = clips.splice(index, 1)
  clips.splice(next, 0, clip)
  if (selected === index) selected = next
  else if (selected === next) selected = index
  renderClips()
}

fileInput.addEventListener('change', () => addFiles(fileInput.files))

function hasFiles(e) {
  return [...(e.dataTransfer?.types || [])].includes('Files')
}

window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  dragDepth += 1
  drop.classList.add('drag')
})
window.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return
  e.preventDefault()
})
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) drop.classList.remove('drag')
})
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  dragDepth = 0
  drop.classList.remove('drag')
  addFiles(e.dataTransfer?.files)
})

clipList.addEventListener('click', (e) => {
  const btn = e.target.closest('button')
  if (!btn || busy) return
  const i = Number(btn.dataset.i)
  if (btn.dataset.act === 'select') selectClip(i)
  if (btn.dataset.act === 'up') moveClip(i, -1)
  if (btn.dataset.act === 'down') moveClip(i, 1)
  if (btn.dataset.act === 'remove') {
    clips.splice(i, 1)
    if (!clips.length) {
      clearAll()
      return
    }
    if (selected === i) selectClip(Math.min(i, clips.length - 1))
    else {
      if (selected > i) selected -= 1
      renderClips()
    }
  }
})

startRange.addEventListener('input', () => applyStart(startRange.value))
endRange.addEventListener('input', () => applyEnd(endRange.value))
startInput.addEventListener('change', () => applyStart(startInput.value))
endInput.addEventListener('change', () => applyEnd(endInput.value))
markStart.addEventListener('click', () => {
  applyStart(player.currentTime)
  player.currentTime = current()?.start || 0
})
markEnd.addEventListener('click', () => {
  applyEnd(player.currentTime)
  player.currentTime = current()?.end || 0
})
startRange.addEventListener('change', () => {
  if (current()) player.currentTime = current().start
})
endRange.addEventListener('change', () => {
  if (current()) player.currentTime = Math.max(0, current().end - 0.04)
})
cutBtn.addEventListener('click', () => cutCurrent())
joinBtn.addEventListener('click', () => joinClips())
clearBtn.addEventListener('click', () => clearAll())
cropToggle.addEventListener('click', () => enableCrop())
cropCancel.addEventListener('click', () => disableCrop())
cropRange.addEventListener('input', () => {
  const clip = current()
  if (!clip) return
  clip.cropPx = Number(cropRange.value)
  syncCropUi()
  renderClips()
})
player.addEventListener('loadeddata', () => syncCropUi())
window.addEventListener('resize', () => syncCropUi())
