import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

export default defineConfig({
  base: './',
  define: { CESIUM_BASE_URL: JSON.stringify('./cesium/') },
  plugins: [
    viteStaticCopy({
      targets: ['Assets', 'ThirdParty', 'Widgets', 'Workers'].map(directory => ({
        src: `node_modules/cesium/Build/Cesium/${directory}`,
        dest: 'cesium',
      })),
    }),
  ],
  build: {
    chunkSizeWarningLimit: 2000,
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
