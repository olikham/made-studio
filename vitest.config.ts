import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: [
    { find: '@shared', replacement: resolve('src/shared') },
    // Only the app's own build turns these into worker threads.
    { find: /^.*\?nodeWorker$/, replacement: resolve('tests/fixtures/no-worker.ts') }
  ] },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' }
})
