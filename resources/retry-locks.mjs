/**
 * Loaded before the HyperFrames CLI. On Windows a virus scanner opens every new file for a moment, and a
 * rename or delete in that moment fails with EBUSY or EPERM. The CLI gives up at once, which lost frame
 * sheets and motion strips. These calls wait for the scanner instead, for up to about four seconds.
 */
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'])
const WAITS = [15, 25, 40, 60, 100, 150, 200, 300, 400, 500, 600, 700, 900]
const asleep = new Int32Array(new SharedArrayBuffer(4))

if (process.platform === 'win32') {
  for (const name of ['renameSync', 'rmSync', 'unlinkSync', 'copyFileSync']) {
    const original = fs[name]
    fs[name] = (...args) => {
      for (let i = 0; ; i++) {
        try { return original(...args) } catch (error) {
          if (i >= WAITS.length || !LOCKED.has(error?.code)) throw error
          Atomics.wait(asleep, 0, 0, WAITS[i])
        }
      }
    }
  }
  for (const name of ['rename', 'rm', 'unlink', 'copyFile']) {
    const original = fs.promises[name]
    fs.promises[name] = async (...args) => {
      for (let i = 0; ; i++) {
        try { return await original(...args) } catch (error) {
          if (i >= WAITS.length || !LOCKED.has(error?.code)) throw error
          await new Promise((done) => setTimeout(done, WAITS[i]))
        }
      }
    }
  }
  syncBuiltinESMExports()
}
