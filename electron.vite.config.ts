import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data: msmedia:",
  "img-src 'self' data: blob: msmedia:",
  "media-src blob: msmedia:",
  "frame-src http://127.0.0.1:* http://localhost:*",
  "connect-src 'self' msmedia: http://127.0.0.1:*",
  "object-src 'none'",
  "base-uri 'none'"
].join('; ')

/** The CSP is added to production builds only; Vite's dev server needs inline scripts. */
const csp = (): Plugin => ({
  name: 'made-studio-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }
  ]
})

const alias = { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') }

export default defineConfig({
  main: { resolve: { alias } },
  preload: {
    resolve: { alias },
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  // Minified: the renderer bundle is parsed on every start, and unminified it was 2.1 MB (U20).
  renderer: { resolve: { alias }, plugins: [react(), tailwindcss(), csp()], build: { minify: 'esbuild' } }
})
