/**
 * Plain-text formats that both people and agents edit: studio/STORYBOARD.md and studio/QA.md.
 * Parsers are tolerant (agents write slightly different Markdown); serialisers are canonical.
 */
import { SCENE_FIELDS, SCENE_STATUSES, type QaIssue, type QaState, type Scene, type SceneField, type SceneStatus, type Storyboard } from './types'

export const STORYBOARD_FORMAT = `Use exactly this Markdown so Made Studio can show and edit it:

# Storyboard: <video title>

<one short paragraph on the overall idea>

## Scene 1: <scene title>
- Time: 0.0–2.5s
- Status: planned
- Dialogue: <voiceover or on-screen words>
- Visuals: <what is on screen>
- Animation: <motion>
- Sound: <music and effects>
- Transition: <into the next scene>
- Assets: <files from assets/ or what is still needed>
- Notes: <anything else>`

export const QA_FORMAT = `Write each problem as one checklist line in studio/QA.md, newest last, for example:
- [ ] 00:03.200 Logo clips the top safe area
- [ ] 00:05.000–00:06.500 Music drowns the voiceover
Use "- [ ]" for open problems. Leave lines that are already ticked as they are.`

/** Seconds from "1.5", "1.5s", "00:01.500", "0:01" or "1:02:03". */
export function parseSeconds(text: string): number | null {
  const t = text.trim().replace(/s(ec(onds?)?)?$/i, '').trim()
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
  const parts = t.split(':')
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null
  return parts.reduce((total, p) => total * 60 + Number(p), 0)
}

const RANGE = /^\s*([\d:.]+\s*s?)\s*(?:–|—|-|to)\s*([\d:.]+\s*s?)\s*$/i
export function parseRange(text: string): [number, number] | null {
  const m = RANGE.exec(text)
  if (!m) return null
  const a = parseSeconds(m[1])
  const b = parseSeconds(m[2])
  return a !== null && b !== null ? [a, b] : null
}

const round = (n: number) => Math.round(n * 1000) / 1000
const FIELD_ALIASES: Record<string, SceneField | 'time' | 'start' | 'end' | 'status'> = {
  time: 'time', timing: 'time', timecode: 'time', duration: 'time', start: 'start', end: 'end', status: 'status',
  dialogue: 'dialogue', dialog: 'dialogue', voiceover: 'dialogue', vo: 'dialogue', script: 'dialogue', copy: 'dialogue', text: 'dialogue',
  visuals: 'visuals', visual: 'visuals', shot: 'visuals', animation: 'animation', motion: 'animation',
  sound: 'sound', audio: 'sound', sfx: 'sound', music: 'sound', transition: 'transition', assets: 'assets', 'required assets': 'assets',
  notes: 'notes', note: 'notes'
}

export const blankScene = (index: number, start = 0, end = start + 2): Scene => ({
  id: `scene-${index + 1}`, title: `Scene ${index + 1}`, start: round(start), end: round(end), status: 'planned',
  dialogue: '', visuals: '', animation: '', sound: '', transition: '', assets: '', notes: ''
})

export function parseStoryboard(markdown: string): Omit<Storyboard, 'exists' | 'updatedAt'> {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  let title = ''
  const intro: string[] = []
  const scenes: Scene[] = []
  let current: Scene | null = null
  let last: SceneField | null = null
  for (const raw of lines) {
    const line = raw.trimEnd()
    const h1 = /^#\s+(.*)$/.exec(line)
    if (h1 && !current) { title = h1[1].replace(/^storyboard\s*[:—–-]?\s*/i, '').trim(); continue }
    const h2 = /^#{2,3}\s+(.*)$/.exec(line)
    if (h2) {
      current = blankScene(scenes.length, scenes.at(-1)?.end ?? 0)
      current.title = h2[1].replace(/^scene\s*\d+\s*[:—–.-]?\s*/i, '').replace(/\*\*/g, '').trim() || `Scene ${scenes.length + 1}`
      scenes.push(current)
      last = null
      continue
    }
    if (!current) { if (line.trim()) intro.push(line.trim()); continue }
    const field = /^\s*[-*]\s+(?:\*\*)?([A-Za-z ]+?)(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/.exec(line)
    const key = field ? FIELD_ALIASES[field[1].trim().toLowerCase()] : undefined
    if (field && key) {
      const value = field[2].trim()
      last = null
      if (key === 'time') { const r = parseRange(value); if (r) { current.start = round(r[0]); current.end = round(r[1]) } }
      else if (key === 'start') { const v = parseSeconds(value); if (v !== null) current.start = round(v) }
      else if (key === 'end') { const v = parseSeconds(value); if (v !== null) current.end = round(v) }
      else if (key === 'status') { const v = value.toLowerCase() as SceneStatus; if (SCENE_STATUSES.includes(v)) current.status = v }
      else { current[key] = current[key] ? `${current[key]}\n${value}` : value; last = key }
      continue
    }
    if (line.trim()) {
      // An indented line continues the previous field; anything else is a note.
      const target: SceneField = last && /^\s{2,}/.test(raw) ? last : 'notes'
      const text = line.trim().replace(/^[-*]\s+/, '')
      current[target] = current[target] ? `${current[target]}\n${text}` : text
      if (target === 'notes') last = 'notes'
    }
  }
  scenes.forEach((s, i) => { s.id = `scene-${i + 1}`; if (s.end < s.start) s.end = s.start })
  return { title, intro: intro.join('\n'), scenes }
}

const LABEL: Record<SceneField, string> = { dialogue: 'Dialogue', visuals: 'Visuals', animation: 'Animation', sound: 'Sound', transition: 'Transition', assets: 'Assets', notes: 'Notes' }
const fmt = (n: number) => `${round(n)}`.replace(/^(\d+)$/, '$1.0')

export function serializeStoryboard(board: Omit<Storyboard, 'exists' | 'updatedAt'>): string {
  const out = [`# Storyboard: ${board.title.trim() || 'Untitled'}`, '']
  if (board.intro.trim()) out.push(board.intro.trim(), '')
  board.scenes.forEach((s, i) => {
    out.push(`## Scene ${i + 1}: ${s.title.trim().replace(/\n/g, ' ') || `Scene ${i + 1}`}`)
    out.push(`- Time: ${fmt(s.start)}–${fmt(s.end)}s`, `- Status: ${s.status}`)
    for (const key of SCENE_FIELDS) {
      const [first, ...rest] = s[key].trim().split('\n')
      out.push(`- ${LABEL[key]}: ${first ?? ''}`.trimEnd(), ...rest.map((l) => `  ${l.trim()}`))
    }
    out.push('')
  })
  return out.join('\n')
}

const ISSUE = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/
const TIME_PREFIX = /^(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?s)(?:\s*(?:–|—|-|to)\s*(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?s))?\s*[:—–-]?\s+/

/** Issues are identified by their line number and text, so editing the file by hand stays safe. */
export function parseQa(markdown: string, source = 'studio/QA.md'): QaIssue[] {
  return markdown.replace(/\r\n?/g, '\n').split('\n').flatMap((line, index) => {
    const m = ISSUE.exec(line)
    if (!m) return []
    let text = m[2].trim()
    let time: number | null = null
    let end: number | null = null
    const t = TIME_PREFIX.exec(text)
    if (t) {
      time = parseSeconds(t[1])
      end = t[2] ? parseSeconds(t[2]) : null
      text = text.slice(t[0].length).trim()
    }
    return [{ id: `${index}:${hash(m[2].trim())}`, text, time, end, done: m[1] !== ' ', source }]
  })
}

export function setQaDone(markdown: string, id: string, done: boolean): string {
  const [line] = id.split(':')
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const index = Number(line)
  const m = ISSUE.exec(lines[index] ?? '')
  if (!m || `${index}:${hash(m[2].trim())}` !== id) throw new Error('That issue changed in studio/QA.md. Reload and try again.')
  lines[index] = lines[index].replace(/\[( |x|X)\]/, done ? '[x]' : '[ ]')
  return lines.join('\n')
}

export function qaTime(seconds: number): string {
  const s = Math.max(0, seconds)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(3).padStart(6, '0')}`
}

export function appendQa(markdown: string, text: string, time: number | null): string {
  const base = markdown.trim() ? markdown.replace(/\s*$/, '\n') : '# QA review\n\n'
  const clean = text.replace(/\s+/g, ' ').trim()
  return `${base}- [ ] ${time !== null ? `${qaTime(time)} ` : ''}${clean}\n`
}

function hash(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** What still blocks internal sign-off. Shared by the interface and the main process. */
export function qaBlockers(state: QaState): string[] {
  const out: string[] = []
  if (!state.validation) out.push('Run the composition check')
  else if (!state.validation.ok) out.push('The composition check failed')
  const open = state.issues.filter((i) => !i.done).length
  if (open) out.push(`${open} open ${open === 1 ? 'issue' : 'issues'}`)
  const manual = state.manual.filter((m) => m.status !== 'pass').length
  if (manual) out.push(`${manual} checklist ${manual === 1 ? 'item' : 'items'} not passed`)
  if (state.missingAssets) out.push(`${state.missingAssets} missing ${state.missingAssets === 1 ? 'asset' : 'assets'}`)
  return out
}
