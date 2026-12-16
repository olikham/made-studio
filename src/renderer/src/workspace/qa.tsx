/** QA: automatic checks, timestamped issues (studio/QA.md), a manual checklist and internal sign-off. */
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { BadgeCheck, CircleAlert, ClipboardPaste, CircleCheck, CircleDashed, CircleX, Clock, Film, Plus, ShieldCheck, Wand, Wrench } from 'lucide-react'
import type { Project, QaState } from '@shared/types'
import { issueText, plainPrompt } from '@shared/mode'
import { qaBlockers } from '@shared/formats'
import { ago, api, attempt, cx, timecode, useBusiness } from '../lib'
import { Button, Dialog, IconButton, Input, Segmented, Spinner, Textarea } from '../ui'
import { useRecords } from '../pages/business-ui'
import { parseClientNotes, roundStatus } from '@shared/client-notes'
import { now, seek, useWork } from './store'

const role = (r: string) => { localStorage.setItem('role', r); window.dispatchEvent(new CustomEvent('studio:role', { detail: r })) }

function Row({ ok, warn, label, detail, action, ...rest }: { ok: boolean | null; warn?: boolean; label: string; detail: string; action?: React.ReactNode; 'data-testid'?: string }) {
  const Icon = ok === null ? CircleDashed : ok ? (warn ? CircleAlert : CircleCheck) : CircleX
  return (
    <li className="flex items-center gap-2 border-b border-line py-1.5" {...rest}>
      <Icon size={14} aria-label={ok === null ? 'not run' : ok ? (warn ? 'warning' : 'passed') : 'failed'} className={cx('shrink-0', ok === null ? 'text-fg-4' : ok ? (warn ? 'text-warn' : 'text-ok') : 'text-bad')} />
      <span className="min-w-0 flex-1"><span className="block text-xs">{label}</span><span className="block truncate text-2xs text-fg-3" title={detail}>{detail}</span></span>
      {action}
    </li>
  )
}

export function QaPanel({ project }: { project: Project }) {
  const version = useWork((w) => w.version)
  const checking = useWork((w) => w.checking)
  const validation = useWork((w) => w.validation)
  const busy = useWork((w) => w.busy)
  const business = useBusiness()
  const [qa, setQa] = useState<QaState | null>(null)
  const [text, setText] = useState('')
  const [stamp, setStamp] = useState(true)
  const [pasting, setPasting] = useState(false)
  const [notes, setNotes] = useState('')
  // Revision rounds agreed in the accepted proposal this project came from, if any.
  const proposals = useRecords('proposals').items ?? []
  const deal = business && proposals.find((p) => p.projectId === project.id && p.status === 'accepted')
  const included = deal ? deal.packages[deal.chosen >= 0 ? deal.chosen : deal.recommended]?.revisions ?? null : null
  const load = useCallback(async () => setQa((await attempt(() => api('qa.get', { projectId: project.id }), 'Could not read QA')) ?? null), [project.id])
  useEffect(() => { void load() }, [load, version, validation])
  if (!qa) return <Spinner label="Reading QA" />

  const open = qa.issues.filter((i) => !i.done)
  const blockers = qaBlockers(qa)
  const call = async (work: () => Promise<QaState>, failure: string) => { const next = await attempt(work, failure); if (next) setQa(next) }
  const add = () => {
    if (!text.trim()) return
    void call(() => api('qa.addIssue', { projectId: project.id, text, time: stamp ? Math.round(now() * 1000) / 1000 : null }), 'Issue not added').then(() => setText(''))
  }

  return (
    <div className="@container h-full min-h-0">
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_minmax(0,1fr)] divide-line @[960px]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] @[960px]:grid-rows-1 @[960px]:divide-x [&>section:nth-child(2)]:border-l [&>section:nth-child(2)]:border-line @[960px]:[&>section:nth-child(2)]:border-l-0 [&>section:nth-child(3)]:col-span-2 [&>section:nth-child(3)]:border-t [&>section:nth-child(3)]:border-line @[960px]:[&>section:nth-child(3)]:col-span-1 @[960px]:[&>section:nth-child(3)]:border-t-0" data-testid="qa-panel">
      <section aria-label="Automatic checks" className="flex min-h-0 flex-col overflow-auto p-2">
        <h3 className="label mb-1">Automatic</h3>
        <ul>
          <Row ok={qa.validation ? qa.validation.ok : null} warn={!!qa.validation?.warnings} label="Composition check"
            detail={qa.validation ? `${qa.validation.errors} errors · ${qa.validation.warnings} warnings · ${ago(qa.validation.ranAt)}` : 'Not run yet'}
            action={<Button size="sm" icon={ShieldCheck} busy={checking} disabled={busy === 'agent'} onClick={() => void useWork.getState().check()}>Run</Button>} />
          {validation && !validation.failure && (() => {
            const house = validation.findings.filter((f) => f.category === 'house')
            const errors = house.filter((f) => f.severity === 'error').length
            return <Row ok={!errors} warn={house.length > errors} label="House style" data-testid="house-row"
              detail={house.length ? house.slice(0, 3).map((f) => f.message).join(' · ') : 'Type size, words on screen, holds, ending and easing all meet the quality bar'} />
          })()}
          <Row ok={qa.render ? qa.render.status === 'completed' && !qa.render.failed : null} warn={!!qa.render?.warned} label="Latest render verification"
            detail={qa.render ? `${qa.render.status === 'completed' ? `${qa.render.failed} failed · ${qa.render.warned} warnings` : 'Render failed'} · ${ago(qa.render.at)}` : 'No render yet'}
            action={<IconButton label="Render" icon={Film} onClick={() => window.dispatchEvent(new Event('studio:render'))} />} />
          {qa.render && qa.render.items.length > 0 && (
            <li className="border-b border-line py-1 pl-5.5" data-testid="render-findings">
              <ul className="flex flex-col gap-0.5">
                {qa.render.items.map((item, n) => (
                  <li key={`${n}-${item.label}`} className="flex items-baseline gap-1.5 text-2xs">
                    <span aria-label={item.status === 'pass' ? 'passed' : item.status === 'warn' ? 'warning' : 'failed'} className={cx('size-1.5 shrink-0 translate-y-[-1px] rounded-full', item.status === 'pass' ? 'bg-ok' : item.status === 'warn' ? 'bg-warn' : 'bg-bad')} />
                    <span className="shrink-0 text-fg-2">{item.label}</span>
                    <span className="min-w-0 truncate text-fg-3" title={item.detail}>{item.detail}</span>
                  </li>
                ))}
              </ul>
            </li>
          )}
          <Row ok={!qa.missingAssets} label="Assets present" detail={qa.missingAssets ? `${qa.missingAssets} missing from disk` : 'Every imported file is in place'} />
          <Row ok warn={qa.scenesOpen > 0} label="Storyboard" detail={qa.scenesOpen ? `${qa.scenesOpen} scenes not approved` : 'All scenes approved, or no storyboard'} />
        </ul>
        <div className="mt-3 flex flex-col gap-1.5">
          <Button icon={Wand} onClick={() => { role('qa'); useWork.setState({ range: null, draft: plainPrompt('Review the current video as a demanding client and a senior motion designer would. Run hyperframes check and hyperframes snapshot --review, then study every review image against the quality bar in CLAUDE.md, the brief, studio/DIRECTION.md and the house style if one fits: pacing, hierarchy, readability, safe areas, clipping, contrast, spelling and audio sync. Record each problem in studio/QA.md with its timestamp, worst first, including weak moments that are not strictly errors. Do not edit composition files.', business) }) }}>Ask the editor for a QA review</Button>
        </div>
      </section>

      <section aria-label="Issues" className="flex min-h-0 flex-col">
        <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1">
          <h3 className="label flex-1 whitespace-nowrap">Issues · {open.length} open</h3>
          {qa.rounds > 0 && (() => { const r = roundStatus(qa.rounds, included, business); return (
            <span data-testid="revision-round" title={r.over ? 'This round is beyond what the proposal included.' : business ? 'Client revision rounds so far' : 'Revision rounds so far'}
              className={cx('tnum shrink-0 truncate rounded-sm px-1.5 py-0.5 text-2xs', r.over ? 'bg-warn-soft text-warn' : 'bg-hover text-fg-2')}>{r.label}</span>
          ) })()}
          <Button size="sm" icon={ClipboardPaste} onClick={() => setPasting(true)}>{business ? 'Paste client notes' : 'Paste feedback'}</Button>
          <Button size="sm" icon={Wrench} disabled={!open.length} onClick={() => {
            role('revision')
            useWork.setState({ range: null, draft: `Fix these QA issues from studio/QA.md with the smallest correct change each, then tick them ("- [x]") in studio/QA.md and run hyperframes check:\n${open.map((i) => `- ${i.time !== null ? `${timecode(i.time)} ` : ''}${issueText(i.text, business)}`).join('\n')}` })
          }}>Send open issues to editor</Button>
        </div>
        <ul className="min-h-0 flex-1 overflow-auto px-2">
          {!qa.issues.length && <li className="py-6 text-center text-xs text-fg-3">No issues recorded. Add one below, or ask the editor for a QA review.</li>}
          {qa.issues.map((i) => (
            <li key={i.id} data-issue={i.done ? 'done' : 'open'} className="flex items-start gap-2 border-b border-line py-1.5">
              <input type="checkbox" aria-label={`Resolved: ${issueText(i.text, business)}`} className="mt-0.5 accent-(--accent)" checked={i.done} onChange={(e) => void call(() => api('qa.issue', { projectId: project.id, id: i.id, done: e.target.checked }), 'Not updated')} />
              {i.time !== null && <button type="button" onClick={() => seek(i.time!)} className="tnum shrink-0 rounded-sm bg-accent-soft px-1 font-mono text-2xs text-accent">{timecode(i.time)}</button>}
              <span className={cx('selectable min-w-0 flex-1 text-xs', i.done && 'text-fg-4 line-through')}>{issueText(i.text, business)}</span>
            </li>
          ))}
        </ul>
        <form className="flex shrink-0 items-center gap-1.5 border-t border-line p-2" onSubmit={(e) => { e.preventDefault(); add() }}>
          <IconButton label={stamp ? 'Issue is stamped with the playhead time' : 'No timestamp'} icon={Clock} active={stamp} onClick={() => setStamp(!stamp)} />
          <Input aria-label="New issue" placeholder={stamp ? `Problem at ${timecode(useWork.getState().time)}` : 'Describe a problem'} value={text} maxLength={600} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" icon={Plus} disabled={!text.trim()}>Add</Button>
        </form>
      </section>

      <Dialog open={pasting} onClose={() => setPasting(false)} width={560} title={business ? 'Paste client notes' : 'Paste feedback'}
        description="Paste the notes as they were sent. Each line becomes an issue, with its time when it has one (0:04, 0:04-0:07, at 12s). This counts as one revision round."
        footer={<>
          <span className="mr-auto text-2xs text-fg-3">{notes.trim() ? `${parseClientNotes(notes).length} issues, ${parseClientNotes(notes).filter((n) => n.time !== null).length} with times` : ''}</span>
          <Button variant="ghost" onClick={() => setPasting(false)}>Cancel</Button>
          <Button variant="primary" disabled={!notes.trim()} onClick={() => void call(() => api('qa.clientNotes', { projectId: project.id, text: notes }), 'Notes not added').then(() => { setPasting(false); setNotes(''); toast.success(business ? 'Client notes added' : 'Feedback added', { description: 'Send open issues to the editor when you are ready.' }) })}>Add as issues</Button>
        </>}>
        <Textarea aria-label={business ? 'Client notes' : 'Feedback'} rows={9} value={notes} placeholder={'0:04 logo bigger\n0:12 cut the um\nLove the music!'} onChange={(e) => setNotes(e.target.value)} />
      </Dialog>

      <section aria-label="Checklist and sign-off" className="flex min-h-0 flex-col overflow-auto p-2">
        <h3 className="label mb-1">Checklist</h3>
        <ul>
          {qa.manual.map((m) => (
            <li key={m.item} className="flex items-center gap-2 border-b border-line py-1" data-check={m.status}>
              <span className="min-w-0 flex-1 text-xs">{m.item}</span>
              <Segmented label={m.item} value={m.status} onChange={(status) => void call(() => api('qa.manual', { projectId: project.id, item: m.item, status }), 'Not saved')}
                options={[{ value: 'open', label: '–' }, { value: 'pass', label: 'Pass' }, { value: 'fail', label: 'Fail' }]} />
            </li>
          ))}
        </ul>
        <div className="mt-3 rounded-md border border-line p-2.5">
          {qa.signedOff ? (
            <p className="flex items-center gap-1.5 text-xs text-ok" data-testid="signed-off"><BadgeCheck size={15} />Internal QA passed {ago(qa.signedOff)}</p>
          ) : (
            <>
              <Button variant="primary" icon={BadgeCheck} disabled={blockers.length > 0 || !!busy} onClick={async () => {
                const next = await attempt(() => api('qa.signOff', { projectId: project.id }), 'Not signed off')
                if (next) { setQa(next); toast.success('Internal QA passed', { description: business ? 'Checkpoint saved and the project moved to client review.' : 'Checkpoint saved. The project is out for review.' }) }
              }}>Sign off internal QA</Button>
              <p className="mt-1.5 text-2xs text-fg-3">{blockers.length ? `Still needed: ${blockers.join(' · ')}` : business ? 'Saves a checkpoint and moves the project to client review.' : 'Saves a checkpoint and marks the project as out for review.'}</p>
            </>
          )}
        </div>
      </section>
    </div>
    </div>
  )
}
