import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
export default defineConfig(({ mode }) => ({
  plugins: [vue()],
  base: './',
  root: mode === 'tour' ? resolve('tour') : resolve('.'),
  // Publish only the current gallery. Older checkouts can leave retired media alongside it.
  publicDir: mode === 'tour' ? resolve('tour/public/site') : 'public',
  resolve: {
    alias: [
      { find: '@jagent/vue/style.css', replacement: resolve('src/style.css') },
      { find: '@jagent/vue', replacement: resolve('src/index.ts') },
    ],
  },
  build:
    mode === 'library'
      ? {
          lib: {
            entry: resolve('library.ts'),
            name: 'JAgentVue',
            formats: ['es', 'iife'],
            fileName: (fmt) => (fmt === 'es' ? 'index.js' : 'jagent-vue.global.js'),
            cssFileName: 'style',
          },
          rollupOptions: { external: ['vue'], output: { globals: { vue: 'Vue' } } },
        }
      : mode === 'tour'
        ? { outDir: resolve('tour-dist'), emptyOutDir: true }
        : { outDir: 'demo-dist' },
}))
