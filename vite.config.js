import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const cesiumAssets = ['Assets', 'ThirdParty', 'Widgets', 'Workers'].map(directory => ({
  src: `node_modules/cesium/Build/Cesium/${directory}`,
  dest: 'cesium',
  rename: { stripBase: 4 },
}))

const notices = [
  ['cesium/LICENSE.md', 'Cesium.md'],
  ['three/LICENSE', 'Three.txt'],
  ['n8ao/LICENSE', 'N8AO.txt'],
  ['@fontsource/barlow-condensed/LICENSE', 'Barlow Condensed.txt'],
  ['@fontsource-variable/dm-sans/LICENSE', 'DM Sans.txt'],
  ['@mapbox/vector-tile/LICENSE.txt', 'Vector Tile.txt'],
  ['@mapbox/point-geometry/LICENSE', 'Point Geometry.txt'],
  ['pbf/LICENSE', 'Pbf.txt'],
  ['earcut/LICENSE', 'Earcut.txt'],
].map(([srcPath, name]) => ({ src: `node_modules/${srcPath}`, dest: 'licenses', rename: { name, stripBase: true } }))

const MIME_TYPES = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
}

// Instant on-demand static serving for Cesium workers/assets in dev mode
// (avoids globbing & watching 345 files synchronously before Vite binds port 3000).
function serveCesiumDev() {
  const cesiumRoot = path.resolve('node_modules/cesium/Build/Cesium')
  const licenseMap = new Map([
    ...notices.map(n => [n.rename.name, path.resolve(n.src)]),
    ['PILOT-LICENSE.md', path.resolve('assets/PILOT-LICENSE.md')],
    ['LAZ-perf.txt', path.resolve('assets/licenses/LAZ-perf.txt')],
  ])
  return {
    name: 'serve-cesium-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0]
        if (cleanUrl.startsWith('/cesium/')) {
          const rel = decodeURIComponent(cleanUrl.slice('/cesium/'.length))
          const full = path.resolve(cesiumRoot, rel)
          if (full.startsWith(cesiumRoot + path.sep) && fs.existsSync(full) && fs.statSync(full).isFile()) {
            const ext = path.extname(full).toLowerCase()
            res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream')
            fs.createReadStream(full).pipe(res)
            return
          }
        } else if (cleanUrl.startsWith('/licenses/')) {
          const name = decodeURIComponent(cleanUrl.slice('/licenses/'.length))
          const full = licenseMap.get(name)
          if (full && fs.existsSync(full)) {
            res.setHeader('Content-Type', MIME_TYPES[path.extname(full).toLowerCase()] || 'text/plain; charset=utf-8')
            fs.createReadStream(full).pipe(res)
            return
          }
        }
        next()
      })
    },
  }
}

export default defineConfig(({ command }) => ({
  base: './',
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    hmr: false,
    watch: {
      ignored: ['**/node_modules/**', '**/dist/**', '**/.aistudio/**', '**/public/**'],
    },
  },
  optimizeDeps: {
    holdUntilCrawlEnd: false,
    include: ['laz-perf/lib/worker/index.js'],
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
  },
  plugins: command === 'build'
    ? [viteStaticCopy({ targets: [...cesiumAssets, ...notices, { src: 'assets/PILOT-LICENSE.md', dest: 'licenses' }, { src: 'assets/licenses/LAZ-perf.txt', dest: 'licenses' }] })]
    : [serveCesiumDev()],
  build: {
    // Cesium bundles its WebGL engine and GLSL shaders into one cached file.
    chunkSizeWarningLimit: 4500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'character'
          if (/node_modules\/(cesium|@cesium)\//.test(id)) return 'globe'
        },
      },
    },
  },
}))
