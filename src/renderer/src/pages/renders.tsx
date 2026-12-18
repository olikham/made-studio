import { useEffect, useMemo, useState } from 'react'
import { remainingLabel, renderRemaining } from '@shared/render-time'
import { money } from '@shared/invoice'
import NumberFlow from '@number-flow/react'
import { toast } from 'sonner'
import { CircleCheck, CircleAlert, CircleX, FileText, Film, FolderOpen, Columns2, Ellipsis, ImageIcon, MessageSquareText, PackageCheck, Play, RotateCcw, Square } from 'lucide-react'
import { FORMATS, type RenderJob } from '@shared/types'
import { ago, api, attempt, bytes, cx, duration, useApp, useBusiness } from '../lib'
import { HOOK_NAMES, hookLabel } from '@shared/hooks'
import { Button, Dialog, Empty, Menu, Page, Progress, Spinner, Switch } from '../ui'
import { CompareDialog } from './compare'

const QA_ICON = { pass: [CircleCheck, 'text-ok', 'Passed'], warn: [CircleAlert, 'text-warn', 'Warning'], fail: [CircleX, 'text-bad', 'Failed'] } as const

const gbp = (n: number) => money(n, 'GBP')

export const VISUAL_CHECKS = ['Transitions feel intentional', 'Typography is consistent and readable', 'Pacing holds attention from the first second', 'Nothing important sits under platform controls', 'Audio lands on visible actions', 'Brand colours and logo are correct']

function Elapsed({ job }: { job: RenderJob }) {
  const [now, setNow] = useState(Date.now())
  const running = job.status === 'rendering'
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [running])
  if (!job.startedAt) return <span>—</span>
  return <span>{duration((job.finishedAt ? new Date(job.finishedAt).getTime() : now) - new Date(job.startedAt).getTime())}</span>
}

/** Pick a cover from moments of the render (black frames and repeats left out), or type a moment. */
export function CoverDialog({ job, open, onClose }: { job: RenderJob; open: boolean; onClose: () => void }) {
  const [frames, setFrames] = useState<{ time: number; url: string }[] | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setFrames(null); setChosen(null); setTyped('')
    void attempt(() => api('covers.candidates', { id: job.id }), 'Could not read frames from the render').then((list) => setFrames(list ?? []))
  }, [open, job.id])
  const business = useBusiness()
  const time = typed.trim() ? Number(typed) : chosen
  return (
    <Dialog open={open} onClose={onClose} title="Choose a cover" width={860} description={`Saved beside the render as a full-size PNG and a 1280-pixel JPEG. It goes in the delivery folder${business ? ' and becomes the portfolio thumbnail' : ''}.`}
      footer={<>
        <label className="mr-auto flex items-center gap-2 text-xs text-fg-3">Or a moment
          <input aria-label="Cover moment in seconds" inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="seconds" className="tnum h-7 w-20 rounded-sm border border-line bg-field px-2 text-fg" />
        </label>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={time === null || !Number.isFinite(time)} onClick={async () => {
          setBusy(true)
          const done = await attempt(() => api('covers.choose', { id: job.id, time: time! }), 'Could not save the cover')
          setBusy(false)
          if (done) { onClose(); toast.success('Cover saved', { action: { label: 'Show', onClick: () => void api('shell.reveal', { path: done.cover! }) } }) }
        }}>Use as cover</Button>
      </>}>
      {frames === null ? <div className="flex h-48 items-center justify-center gap-2 text-xs text-fg-3"><Spinner label="Finding moments" /> Finding moments…</div>
        : !frames.length ? <Empty icon={ImageIcon} title="No usable frames">Type a moment in seconds instead.</Empty>
        : <div className="grid max-h-[60vh] grid-cols-4 gap-2 overflow-auto" role="listbox" aria-label="Cover moments">
            {frames.map((f) => (
              <button key={f.time} type="button" role="option" aria-selected={chosen === f.time && !typed} data-testid="cover-option"
                onClick={() => { setChosen(f.time); setTyped('') }}
                className={cx('group relative overflow-hidden rounded-sm bg-stage outline-offset-2', chosen === f.time && !typed ? 'outline-2 outline-(--accent)' : 'hover:opacity-90')}>
                <img src={f.url} alt={`Frame at ${f.time.toFixed(1)} seconds`} className="aspect-video w-full object-contain" />
                <span className="tnum absolute right-1 bottom-1 rounded-sm bg-black/60 px-1 font-mono text-2xs text-white">{f.time.toFixed(1)}s</span>
              </button>
            ))}
          </div>}
    </Dialog>
  )
}

/** Makes the offline review page for a render and shows the folder. */
function ReviewDialog({ job, open, onClose }: { job: RenderJob; open: boolean; onClose: () => void }) {
  const business = useBusiness()
  const [zip, setZip] = useState(true)
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onClose={onClose} title="Make a review page"
      description={`A folder with this video and a page ${business ? 'the client opens' : 'that opens'} in any browser. ${business ? 'They' : 'Whoever watches can'} pause, write notes at moments and copy them back to you. Nothing is uploaded or sent: you send the folder or zip yourself.`}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} onClick={async () => {
          setBusy(true)
          const made = await attempt(() => api('review.make', { id: job.id, zip }), 'Could not make the review page')
          setBusy(false)
          if (!made) return
          onClose()
          toast.success('Review page ready', { description: `When the notes come back, paste them into QA${business ? ' → Client notes' : ''}.`, action: { label: 'Show', onClick: () => void api('shell.reveal', { path: made.zip ?? made.page }) } })
        }}>Make review page</Button>
      </>}>
      <Switch checked={zip} onChange={setZip} label="Also make a .zip" hint="One file to attach or upload yourself. The folder stays too." />
      {job.settings.format === 'mov' && <p className="mt-3 text-xs text-bad">Browsers cannot play ProRes MOV. Render an MP4 for review.</p>}
    </Dialog>
  )
}

export function RenderRow({ job }: { job: RenderJob }) {
  const business = useBusiness()
  const [cover, setCover] = useState(false)
  const [review, setReview] = useState(false)
  const [compare, setCompare] = useState<RenderJob | null>(null)
  const all = useApp((st) => st.renders)
  const others = useMemo(() => all.filter((r) => r.projectId === job.projectId && r.id !== job.id && r.status === 'completed' && r.url && r.settings.format !== 'mov').slice(0, 6), [all, job.projectId, job.id])
  const [log, setLog] = useState<string | null>(null)
  const [watch, setWatch] = useState(false)
  const [deliver, setDeliver] = useState(false)
  const [source, setSource] = useState(false)
  const [zip, setZip] = useState(false)
  // Platform versions of this project (W2) and which of them have a finished render to deliver.
  const projects = useApp((s) => s.projects)
  const versions = projects.filter((p) => p.versionOf === job.projectId)
  const renders = useApp((s) => s.renders)
  const readyVersions = versions.filter((v) => renders.some((r) => r.projectId === v.id && r.status === 'completed' && !r.qa.some((q) => q.status === 'fail')))
  const [withVersions, setWithVersions] = useState(true)
  // Hook variants of this project (W3) with a finished render, delivered beside the main video.
  const readyHooks = job.settings.variant || job.settings.shape ? [] : HOOK_NAMES.filter((n) => renders.some((r) => r.projectId === job.projectId && r.settings.variant === n && r.status === 'completed' && !r.qa.some((q) => q.status === 'fail')))
  const [withHooks, setWithHooks] = useState(true)
  const [seen, setSeen] = useState<string[]>([])
  const [balance, setBalance] = useState<{ amount: number } | null>(null)
  const [invoice, setInvoice] = useState(true)
  const running = job.status === 'rendering' || job.status === 'queued'
  const worst = job.qa.some((q) => q.status === 'fail') ? 'fail' : job.qa.some((q) => q.status === 'warn') ? 'warn' : 'pass'
  const [QaIcon, qaTone] = QA_ICON[worst]
  const s = job.settings
  return (
    <article className="border-b border-line px-4 py-2.5" data-status={job.status} data-job={job.id}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <button type="button" className="truncate font-medium hover:underline" onClick={() => useApp.getState().go('workspace', job.projectId)}>{job.projectName}{job.settings.variant ? ` · ${hookLabel(job.settings.variant)}` : ''}{job.settings.shape ? ` · ${job.settings.shape}` : ''}</button>
          <div className="tnum truncate text-2xs text-fg-3">{FORMATS[s.preset].label} · {s.format.toUpperCase()} · {s.quality} · {s.fps} fps{s.resolution === 'double' ? ' · 2× upscale' : ''}{s.gpu ? ' · GPU encode' : ''} · {ago(job.createdAt)}</div>
        </div>
        <div className="tnum w-24 text-right text-xs text-fg-3"><Elapsed job={job} /></div>
        <div className="tnum w-20 text-right text-xs text-fg-3">{job.size ? bytes(job.size) : ''}</div>
        <div role="status" className={cx('w-24 text-right text-xs capitalize', job.status === 'completed' ? 'text-ok' : job.status === 'failed' ? 'text-bad' : 'text-fg-2')}>{job.status}</div>
        <div className="flex min-w-80 shrink-0 justify-end gap-1.5 pl-2">
          {running && <Button size="sm" icon={Square} onClick={() => void attempt(() => api('render.cancel', { id: job.id }))}>Cancel</Button>}
          {['failed', 'cancelled', 'interrupted'].includes(job.status) && <Button size="sm" icon={RotateCcw} onClick={() => void attempt(() => api('render.retry', { id: job.id }), 'Could not retry')}>Retry</Button>}
          {job.url && <>
            <Button size="sm" icon={Play} onClick={() => setWatch(true)}>Preview</Button>
            <Menu trigger={<button type="button" aria-label="More for this render" data-testid="render-more" className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs text-fg-2 hover:bg-hover hover:text-fg"><Ellipsis size={14} />More</button>}
              items={[
                { label: job.cover ? 'Change cover…' : 'Choose cover…', icon: ImageIcon, onSelect: () => setCover(true) },
                { label: 'Make review page…', icon: MessageSquareText, onSelect: () => setReview(true) },
                ...(others.length ? ['separator' as const, ...others.map((o) => ({ label: `Compare with ${o.settings.quality}, ${ago(o.finishedAt ?? o.createdAt)}`, icon: Columns2, onSelect: () => setCompare(o) }))] : [])
              ]} />
            <Button size="sm" icon={PackageCheck} onClick={() => {
              setSeen([]); setBalance(null); setInvoice(true); setDeliver(true)
              if (business) void api('invoices.balance', { projectId: job.projectId }).then(setBalance, () => setBalance(null))
            }}>Deliver</Button>
          </>}
          <Button size="sm" variant="ghost" icon={FolderOpen} aria-label="Open output folder" onClick={() => void attempt(() => api('shell.openPath', { path: job.output.replace(/[\\/][^\\/]+$/, '') }), 'Folder unavailable')}>Folder</Button>
          <Button size="sm" variant="ghost" icon={FileText} disabled={job.status === 'queued'} onClick={async () => setLog((await attempt(() => api('render.log', { id: job.id }))) ?? null)}>Log</Button>
        </div>
      </div>
      {running && (
        <div className="mt-2 flex items-center gap-3">
          <Progress value={job.progress} label={`Render progress for ${job.projectName}`} />
          <span className="tnum w-10 text-right text-xs"><NumberFlow value={job.progress} suffix="%" /></span>
          <span className="tnum w-52 truncate text-2xs text-fg-3">{job.stage}</span>
          {job.status === 'rendering' && <span className="tnum w-36 truncate text-right text-2xs text-fg-3" data-testid="render-eta">{remainingLabel(renderRemaining(job.progress, job.startedAt))}</span>}
        </div>
      )}
      {job.error && <pre className="selectable mt-2 max-h-28 overflow-auto rounded-sm bg-chrome p-2 font-mono text-2xs whitespace-pre-wrap text-bad">{job.error}</pre>}
      {job.qa.length > 0 && (
        <details className="mt-1.5 text-xs">
          <summary className="flex cursor-default items-center gap-1.5 text-fg-3"><QaIcon size={13} className={qaTone} />{job.qa.filter((q) => q.status === 'pass').length} of {job.qa.length} automated checks passed{job.delivered && ' · delivered'}</summary>
          <ul className="selectable mt-1 space-y-0.5 pl-1">
            {job.qa.map((q) => { const [Icon, tone, word] = QA_ICON[q.status]; return (
              <li key={q.label} className="flex items-start gap-2"><Icon size={13} className={cx('mt-0.5 shrink-0', tone)} aria-label={word} /><span className="w-28 shrink-0 text-fg-2">{q.label}</span><span className="text-fg-3">{q.detail}</span></li>
            ) })}
          </ul>
        </details>
      )}
      {job.url && <CoverDialog job={job} open={cover} onClose={() => setCover(false)} />}
      {job.url && <ReviewDialog job={job} open={review} onClose={() => setReview(false)} />}
      {compare && <CompareDialog a={compare} b={job} open onClose={() => setCompare(null)} />}
      <Dialog open={log !== null} onClose={() => setLog(null)} title="Render log" width={820}>
        <pre className="selectable font-mono text-2xs whitespace-pre-wrap text-fg-2">{log}</pre>
      </Dialog>
      <Dialog open={watch} onClose={() => setWatch(false)} title={job.projectName} width={760}>
        {job.url && <video src={job.url} controls autoPlay className="max-h-[70vh] w-full rounded-md bg-stage" />}
        <p className="mt-2 text-xs text-fg-3">{job.settings.format === 'mov' ? 'MOV (ProRes) may not play here. Open the folder to play it in a desktop player.' : ''}</p>
      </Dialog>
      <Dialog open={deliver} onClose={() => setDeliver(false)} title="Deliver this render" description={`Makes a new versioned folder under your export directory: the video, captions from the logged speech, the cover if you chose one, and a README${business ? ' for the client' : ''}. Nothing is sent to anyone.`}
        footer={<>
          <Button variant="ghost" onClick={() => setDeliver(false)}>Cancel</Button>
          <Button variant="primary" disabled={seen.length < VISUAL_CHECKS.length || worst === 'fail'} onClick={async () => {
            const folder = await attempt(() => api('render.deliver', { id: job.id, includeSource: source, zip, versions: withVersions && readyVersions.length > 0, hooks: withHooks && readyHooks.length > 0 }), 'Delivery failed')
            if (!folder) return
            setDeliver(false)
            toast.success('Delivery folder created', { description: folder, action: { label: 'Open', onClick: () => void api('shell.openPath', { path: folder }) } })
            if (business && balance && invoice) {
              const made = await attempt(() => api('invoices.draftBalance', { projectId: job.projectId }), 'The balance invoice was not written')
              if (made) toast.success(`Draft invoice ${made.number} for ${gbp(made.amount)}`, { description: 'Check it in Finances, then send it yourself.', action: { label: 'Open', onClick: () => { useApp.setState({ focus: made.id }); useApp.getState().go('finances') } } })
            }
          }}>Create delivery folder</Button>
        </>}>
        <fieldset className="space-y-1.5">
          <legend className="label mb-2">Visual review (your judgement)</legend>
          {VISUAL_CHECKS.map((c) => (
            <label key={c} className="flex items-center gap-2"><input type="checkbox" className="accent-(--accent)" checked={seen.includes(c)} onChange={(e) => setSeen(e.target.checked ? [...seen, c] : seen.filter((x) => x !== c))} />{c}</label>
          ))}
        </fieldset>
        <div className="mt-4 space-y-3 border-t border-line pt-3">
          <Switch checked={source} onChange={setSource} label="Include project source files" hint={`${business ? 'Only if the client requires them. ' : ''}Agent files and notes are left out.`} />
          {versions.length > 0 && <div data-testid="deliver-versions"><Switch checked={withVersions && readyVersions.length > 0} onChange={setWithVersions}
            label={readyVersions.length ? `Include ${readyVersions.length === 1 ? 'the version' : `${readyVersions.length} versions`}, one folder per size` : 'No version has a finished render yet'}
            hint={versions.map((v) => `${v.width}×${v.height}${readyVersions.includes(v) ? '' : ' (not rendered)'}`).join(' · ')} /></div>}
          {readyHooks.length > 0 && <div data-testid="deliver-hooks"><Switch checked={withHooks} onChange={setWithHooks}
            label={`Include the ${readyHooks.length} hook variants`} hint={`As ${readyHooks.join(', ')} beside the main video, for testing.`} /></div>}
          <Switch checked={zip} onChange={setZip} label="Also make a .zip" hint="One file beside the folder, ready to attach or upload yourself." />
          {!job.cover && <p className="text-2xs text-fg-3">No cover chosen yet. Close this and choose Cover to include one.</p>}
        </div>
        {business && balance && <div className="mt-3 border-t border-line pt-3" data-testid="balance-invoice"><Switch checked={invoice} onChange={setInvoice} label={`Create a draft balance invoice of ${gbp(balance.amount)}`} hint="What is left of the project price after invoices already raised. Due in 14 days, saved as a draft in Finances. Nothing is sent." /></div>}
        {worst === 'fail' && <p className="mt-3 text-xs text-bad">An automated check failed. Fix it and render again.</p>}
      </Dialog>
    </article>
  )
}

export function Renders() {
  const { renders } = useApp()
  return (
    <Page title="Render queue">
      {renders.length ? renders.map((job) => <RenderRow key={job.id} job={job} />)
        : <Empty big icon={Film} title="Nothing in the queue">Open a project and choose Render. Progress, logs and checks appear here.</Empty>}
    </Page>
  )
}
