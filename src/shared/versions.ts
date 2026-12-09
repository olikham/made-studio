/**
 * Platform versions (W2). A composition is laid out for one frame, so a version at another size is an
 * editing job: Made Studio makes the linked copy at the new size and writes the brief; the editor reflows.
 */
import type { FormatId } from './types'
import { captionBox } from './caption-track'

export const VERSION_ASPECTS = ['9:16', '1:1', '16:9', '4:5'] as const
export type VersionAspect = (typeof VERSION_ASPECTS)[number]

export const VERSION_INFO: Record<VersionAspect, { label: string; slug: string; platform: FormatId; for: string }> = {
  '9:16': { label: 'Vertical 9:16', slug: '9x16', platform: 'tiktok', for: 'TikTok, Reels, Shorts' },
  '1:1': { label: 'Square 1:1', slug: '1x1', platform: 'square', for: 'feeds and ads' },
  '16:9': { label: 'Landscape 16:9', slug: '16x9', platform: 'youtube', for: 'YouTube and websites' },
  '4:5': { label: 'Portrait 4:5', slug: '4x5', platform: 'custom', for: 'Instagram and Facebook feeds' }
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/** The frame of a version: the source's short side kept (1080 for a 1080p source), the long side from the shape. */
export function versionSize(aspect: VersionAspect, source: { width: number; height: number }): { width: number; height: number } {
  const base = Math.min(source.width, source.height)
  const [w, h] = aspect.split(':').map(Number)
  return w >= h ? { width: even((base * w) / h), height: even(base) } : { width: even(base), height: even((base * h) / w) }
}

/** The shape a frame already has, if it is one of the version shapes. */
export function aspectOf(width: number, height: number): VersionAspect | null {
  return VERSION_ASPECTS.find((a) => { const [w, h] = a.split(':').map(Number); return Math.abs(width / height - w / h) < 0.01 }) ?? null
}

export const versionName = (name: string, aspect: VersionAspect) => `${name.replace(/ – (9x16|1x1|16x9|4x5)$/, '')} – ${VERSION_INFO[aspect].slug}`.slice(0, 120)

/** Set the composition's frame in an HTML file: the root and every scene that used the old frame. */
export function resizeComposition(html: string, from: { width: number; height: number }, to: { width: number; height: number }): string {
  return html
    .replace(/content="width=\d+, height=\d+"/, `content="width=${to.width}, height=${to.height}"`)
    .replace(/(html,\s*body\s*\{[^}]*?width:\s*)\d+px/, `$1${to.width}px`)
    .replace(/(html,\s*body\s*\{[^}]*?height:\s*)\d+px/, `$1${to.height}px`)
    .replace(new RegExp(`data-width="${from.width}"`, 'g'), `data-width="${to.width}"`)
    .replace(new RegExp(`data-height="${from.height}"`, 'g'), `data-height="${to.height}"`)
}

const pct = (n: number) => `${Math.round(n * 100)}%`

/** The fixed brief the editor gets for a new version. */
export function versionInstruction(a: { name: string; aspect: VersionAspect; from: { width: number; height: number }; to: { width: number; height: number } }): string {
  const info = VERSION_INFO[a.aspect]
  const box = captionBox(info.platform, a.to.width, a.to.height)
  return [
    `This project is the ${info.label} version of “${a.name}”, for ${info.for}. Made Studio has already set the canvas to ${a.to.width}×${a.to.height} (it was ${a.from.width}×${a.from.height}); every scene is still laid out for the old frame.`,
    `Reflow every scene for the new frame:`,
    `- Keep every scene's timing, order and duration, the audio, and the brand (fonts, colours, logo) exactly as they are.`,
    `- Re-lay out each scene for ${a.to.width}×${a.to.height}: reposition and resize text, graphics and video so the frame is filled with no empty bars, and nothing is cut off at the edges.`,
    `- Keep all text, captions, logos and calls to action inside the safe zone: ${pct(box.left)}–${pct(box.right)} across and ${pct(box.top)}–${pct(box.bottom)} down the frame.`,
    `- Never crop through a face or the main subject: reframe footage (object-position, scale) to keep faces and the product whole and in frame.`,
    `- Rewrite any CSS that still assumes the old ${a.from.width}×${a.from.height} frame (fixed pixel sizes, positions, aspect ratios).`,
    `Then run the check, look at a snapshot of every scene at the new size, and fix anything cramped, off-frame or outside the safe zone before you finish.`
  ].join('\n')
}
