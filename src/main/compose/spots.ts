/** Finds the words on the picture that is playing, so they can be clicked. The player's page is another address, so the window cannot look for itself. */
import type { BrowserWindow } from 'electron'
import type { Spot } from '@shared/compose'

/** Runs inside the video's own page. */
const LOOK = `(() => {
  const root = document.querySelector('[data-composition-id="main"]')
  if (!root || !root.querySelector('[data-word]')) return null
  const R = root.getBoundingClientRect(), seen = []
  for (const el of root.querySelectorAll('[data-word]')) {
    const scene = el.closest('[data-composition-id]:not([data-composition-id="main"])')
    let shown = 1
    for (let e = el; e && e !== root; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden') { shown = 0; break } shown *= Number(s.opacity) }
    if (!scene || shown < 0.2) continue
    const range = document.createRange(); range.selectNodeContents(el)
    let b = range.getBoundingClientRect(); if (b.width < 2 || b.height < 2) b = el.getBoundingClientRect()
    const x = Math.max(b.left, R.left), y = Math.max(b.top, R.top), r = Math.min(b.right, R.right), d = Math.min(b.bottom, R.bottom)
    if (r - x < 4 || d - y < 4) continue
    seen.push({ sceneId: scene.getAttribute('data-composition-id'), wordId: el.getAttribute('data-word'), x: (x - R.left) / R.width, y: (y - R.top) / R.height, w: (r - x) / R.width, h: (d - y) / R.height })
  }
  return seen.slice(0, 40)
})()`

const share = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0

export async function wordSpots(window: BrowserWindow | null, ours: (url: string) => boolean): Promise<Spot[]> {
  // While a changed video loads there are two players; the newest one is last.
  const frames = (window?.webContents.mainFrame.framesInSubtree ?? []).filter((f) => { try { return ours(f.url) } catch { return false } }).reverse()
  for (const frame of frames) {
    const found = await frame.executeJavaScript(LOOK).catch(() => null) as unknown
    if (Array.isArray(found)) return found.flatMap((s: Record<string, unknown>) => typeof s?.sceneId === 'string' && typeof s.wordId === 'string' ? [{ sceneId: s.sceneId, wordId: s.wordId, x: share(s.x), y: share(s.y), w: share(s.w), h: share(s.h) }] : [])
  }
  return []
}
