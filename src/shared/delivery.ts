/** The plain-English note in every delivery folder (V4). Pure. */
import { FORMATS, type RenderJob } from './types'

export interface DeliveryNoteInput {
  project: string
  client: string
  /** Who made it. Empty leaves the name out. */
  by: string
  version: number
  file: string
  job: Pick<RenderJob, 'settings' | 'qa' | 'size'>
  width: number
  height: number
  duration: number
  captions: boolean
  cover: boolean
  sourceIncluded: boolean
  /** QA issues closed since the last delivery. */
  fixed: string[]
  deliveredAt: Date
}

const mb = (bytes: number | null) => (bytes ? `${(bytes / 1_048_576).toFixed(1)} MB` : 'unknown size')
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

export function deliveryNote(d: DeliveryNoteInput): string {
  const s = d.job.settings
  const loud = d.job.qa.find((q) => q.label === 'Loudness')?.detail
  const lines = [
    `${d.project}${d.client ? ` for ${d.client}` : ''}, version ${d.version}`,
    `Delivered ${d.deliveredAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}${d.by.trim() ? ` by ${d.by.trim()}` : ''}`,
    '',
    'In this folder',
    `- ${d.file}: the video. ${d.width}×${d.height}, ${s.fps} fps, ${clock(d.duration)} long, ${s.format.toUpperCase()}, ${mb(d.job.size)}.`,
    ...(d.captions ? ['- captions.srt and captions.vtt: the spoken words as a captions file. Upload one alongside the video (YouTube, LinkedIn and most players take either).'] : []),
    ...(d.cover ? ['- cover.png and cover-1280.jpg: the cover image, full size and a smaller copy for upload forms.'] : []),
    ...(d.sourceIncluded ? ['- source: the project files.'] : []),
    '- delivery.json: the technical record of this delivery.',
    '',
    'Made for',
    `- ${s.preset === 'custom' ? 'Its own composition size' : FORMATS[s.preset].label}.${loud ? ` Sound level ${loud}.` : ''}`,
  ]
  if (d.fixed.length) {
    lines.push('', 'Changed since the last version')
    lines.push(...d.fixed.slice(0, 30).map((f) => `- ${f}`))
    if (d.fixed.length > 30) lines.push(`- and ${d.fixed.length - 30} more`)
  }
  lines.push('', 'Any notes: reply with the time in the video and what to change, for example "0:12 make the logo bigger".', '')
  return lines.join('\r\n')
}
