import { defineConfig } from 'vite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const coreDir = path.join(root, 'node_modules/@ffmpeg/core/dist/esm')

const coreFiles = {
  '/ffmpeg/ffmpeg-core.js': { file: 'ffmpeg-core.js', type: 'text/javascript' },
  '/ffmpeg/ffmpeg-core.wasm': { file: 'ffmpeg-core.wasm', type: 'application/wasm' },
}

function serveCore(req, res, next) {
  const url = req.url?.split('?')[0]
  const entry = coreFiles[url]
  if (!entry) return next()
  const full = path.join(coreDir, entry.file)
  if (!fs.existsSync(full)) {
    res.statusCode = 404
    res.end('ffmpeg core missing')
    return
  }
  res.setHeader('Content-Type', entry.type)
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  fs.createReadStream(full).pipe(res)
}

function ffmpegCorePlugin() {
  return {
    name: 'ffmpeg-core',
    configureServer(server) {
      server.middlewares.use(serveCore)
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0]
        if (!coreFiles[url]) return next()
        const distFile = path.join(root, 'dist', url)
        if (fs.existsSync(distFile)) return next()
        return serveCore(req, res, next)
      })
    },
    closeBundle() {
      const out = path.join(root, 'dist/ffmpeg')
      fs.mkdirSync(out, { recursive: true })
      for (const name of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) {
        fs.copyFileSync(path.join(coreDir, name), path.join(out, name))
      }
    },
  }
}

export default defineConfig({
  plugins: [ffmpegCorePlugin()],
})
