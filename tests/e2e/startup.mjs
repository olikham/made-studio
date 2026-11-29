/** Launches three times in a row, reopening immediately, and reports time to a usable window. */
import { launch } from './harness.mjs'

for (let i = 0; i < 3; i++) {
  const started = Date.now()
  const s = await launch('accept')
  console.log(`window usable after ${Date.now() - started} ms (includes test harness)`)
  if (i === 2) {
    const kb = await s.app.evaluate(({ app }) => app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0))
    console.log(`idle memory ${(kb / 1024).toFixed(0)} MB`)
  }
  await s.app.close()
}
// Playwright can leave a handle open after the last close, which would keep Node alive.
process.exit(0)
