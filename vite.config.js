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
  ['@fontsource/barlow-condensed/LICENSE', 'Barlow Condensed.txt'],
  ['@fontsource-variable/dm-sans/LICENSE', 'DM Sans.txt'],
  ['@mapbox/vector-tile/LICENSE.txt', 'Vector Tile.txt'],
  ['@mapbox/point-geometry/LICENSE', 'Point Geometry.txt'],
  ['pbf/LICENSE', 'Pbf.txt'],
  ['earcut/LICENSE', 'Earcut.txt'],
].map(([path, name]) => ({ src: `node_modules/${path}`, dest: 'licenses', rename: { name, stripBase: true } }))

export default defineConfig({
  base: './',
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    hmr: false,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
  },
  plugins: [
    viteStaticCopy({ targets: [...cesiumAssets, ...notices, { src: 'assets/PILOT-LICENSE.md', dest: 'licenses' }] }),
  ],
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
})
