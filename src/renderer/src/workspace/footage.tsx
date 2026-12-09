import { useEffect, useState } from 'react'
import { AudioLines, Film, ScrollText } from 'lucide-react'
import type { FootageLog } from '@shared/footage'
import { projectFileUrl } from '@shared/review'
import { cx } from '../lib'
import { Button, Dialog } from '../ui'
import { compose, useWork } from './store'

const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const fillersIn = (log: FootageLog, l: { start: number; end: number }) => (log.fillers ?? []).filter((f) => f.start >= l.start - 0.01 && f.end <= l.end + 0.01)

const t = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`

/** The editor's log of one clip: overview, shots and transcript. Lines can be picked for a paper edit. */
/** A spoken moment chosen in the command menu, waiting for its project's footage to open (V7). */
export const footageFocus: { current: { projectId: string; relPath: string; lineIndex: number } | null } = { current: null }
export const FOOTAGE_FOCUS = 'studio:footage-focus'

export function FootageDialog({ log, dir, onClose, focus = null }: { log: FootageLog | null; dir: string; onClose: () => void; focus?: number | null }) {
  const [picked, setPicked] = useState<number[]>([])
  const [sheet, setSheet] = useState(0)
  useEffect(() => {
    setPicked(focus !== null && log?.lines[focus] ? [focus] : []); setSheet(0)
    if (focus !== null) requestAnimationFrame(() => document.querySelector(`[data-line="${focus}"]`)?.scrollIntoView({ block: 'center' }))
  }, [log?.relPath, focus])
  if (!log) return null
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i].sort((a, b) => a - b)))
  const paperEdit = () => {
    const lines = picked.map((i) => log.lines[i])
    compose(`Paper edit: cut these lines from ${log.relPath} into the video, in this order, as one clean sequence. Times are in the file. Cut tightly around each line (no pauses, breaths or filler), hide every jump cut with a punch-in, B-roll or a graphic, and keep the sound smooth across each cut.\n${lines.map((l) => `- ${l.start.toFixed(2)}–${l.end.toFixed(2)}s: "${l.text}"`).join('\n')}`, { role: 'editor' })
    onClose()
  }
  return (
    <Dialog open onClose={onClose} width={860} title={log.relPath.split('/').pop()!} description={`Footage log · ${log.kind}${log.duration ? ` · ${t(log.duration)}` : ''}${log.kind === 'video' ? ` · ${log.shots.length} ${log.shots.length === 1 ? 'shot' : 'shots'}` : ''}`}
      footer={<>
        <span className="mr-auto text-2xs text-fg-3">{log.speech ? 'Pick lines to build a paper edit.' : ''}</span>
        <Button variant="ghost" onClick={onClose}>Close</Button>
        {log.speech && <Button variant="primary" disabled={!picked.length} onClick={paperEdit} data-testid="paper-edit">Cut {picked.length || ''} {picked.length === 1 ? 'line' : 'lines'} in</Button>}
      </>}>
      <div className="flex max-h-[62vh] flex-col gap-3 overflow-auto" data-testid="footage-log">
        {log.sheets.length > 0 && (
          <section aria-label="Overview">
            <img src={projectFileUrl(dir, log.sheets[sheet])} alt={`Overview of ${log.relPath}`} className="max-h-[46vh] w-full rounded-[4px] bg-stage object-contain" />
            {log.sheets.length > 1 && <div className="mt-1 flex gap-1">{log.sheets.map((s, i) => <Button key={s} size="sm" variant={i === sheet ? 'secondary' : 'ghost'} onClick={() => setSheet(i)}>Sheet {i + 1}</Button>)}</div>}
          </section>
        )}
        {log.notes.length > 0 && <p className="text-2xs text-warn">{log.notes.join(' ')}</p>}
        {log.speech ? (
          <section aria-label="Transcript">
            <h3 className="mb-1 text-2xs font-medium tracking-[0.03em] text-fg-3 uppercase">Transcript · {n(log.lines.length, 'line')} · {n(log.pauses.length, 'cuttable pause')} · {n(log.fillers?.length ?? 0, 'filler')} · {n(log.retakes?.length ?? 0, 'retake')}</h3>
            <ul className="selectable">
              {log.lines.map((l, i) => (
                <li key={i} data-line={i}>
                  <button type="button" onClick={() => toggle(i)} aria-pressed={picked.includes(i)}
                    className={cx('flex w-full gap-3 rounded-sm px-1.5 py-1 text-left text-xs hover:bg-hover', picked.includes(i) && 'bg-accent-soft text-fg')}>
                    <span className="tnum w-24 shrink-0 font-mono text-2xs text-fg-3">{t(l.start)}–{t(l.end)}</span>
                    <span className="min-w-0 flex-1">{l.text}</span>
                    {fillersIn(log, l).length > 0 && <span className="shrink-0 rounded-sm bg-warn-soft px-1 text-2xs text-warn" data-testid="filler-badge" title={`Filler words to trim: ${fillersIn(log, l).map((f) => f.word).join(', ')}`}>{fillersIn(log, l).map((f) => f.word).join(', ')}</span>}
                    {log.retakes?.some((r) => r.a.start === l.start) && <span className="shrink-0 rounded-sm bg-hover px-1 text-2xs text-fg-2" title="The next line starts the same way: a likely retake">retake</span>}
                    {picked.includes(i) && <span className="tnum shrink-0 font-mono text-2xs text-accent">{picked.indexOf(i) + 1}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : <p className="text-xs text-fg-3">No speech in this clip.</p>}
        {log.kind === 'video' && log.shots.length > 1 && (
          <section aria-label="Shots">
            <h3 className="mb-1 text-2xs font-medium tracking-[0.03em] text-fg-3 uppercase">Shots</h3>
            <p className="tnum font-mono text-2xs text-fg-2">{log.shots.map((s, i) => `${i + 1}. ${t(s.start)}–${t(s.end)}`).join('   ')}</p>
          </section>
        )}
      </div>
    </Dialog>
  )
}

/** The small badge on an asset row: logged (with speech or not), or waiting. */
export function FootageBadge({ relPath, onOpen }: { relPath: string; onOpen: (log: FootageLog) => void }) {
  const footage = useWork((s) => s.footage)
  const log = footage?.logs.find((l) => l.relPath === relPath)
  if (!log) return null
  const Icon = log.speech ? ScrollText : log.kind === 'video' ? Film : AudioLines
  return (
    <button type="button" data-testid="footage-badge" onClick={(e) => { e.stopPropagation(); onOpen(log) }}
      title={log.speech ? `Transcript and shots logged (${log.lines.length} lines). Open the log.` : 'Logged. Open the log.'}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg">
      <Icon size={13} />
    </button>
  )
}
