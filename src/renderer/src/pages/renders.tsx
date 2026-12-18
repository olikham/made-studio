import { useEffect, useMemo, useState } from 'react'
import { remainingLabel, renderRemaining } from '@shared/render-time'
import { money } from '@shared/invoice'
import NumberFlow from '@number-flow/react'
import { toast } from 'sonner'
import { CircleCheck, CircleAlert, CircleX, Columns2, Ellipsis, FileText, Film, FolderOpen, ImageIcon, MessageSquareText, PackageCheck, Play, RotateCcw, Square, X } from 'lucide-react'
import { Dialog as Sheet } from '@base-ui/react/dialog'
import { FORMATS, type RenderJob } from '@shared/types'
import { ago, api, attempt, bytes, cx, useApp, useBusiness } from '../lib'
import { HOOK_NAMES, hookLabel } from '@shared/hooks'
import { Button, Cover, Dialog, Empty, IconButton, Menu, Quiet, Spinner, Switch } from '../ui'
import { CompareDialog } from './compare'
import { media, PLAYS } from './covers'

const QA_ICON = { pass: [CircleCheck, 'text-ok', 'Passed'], warn: [CircleAlert, 'text-warn', 'Warning'], fail: [CircleX, 'text-bad', 'Failed'] } as const

const gbp = (n: number) => money(n, 'GBP')

export const VISUAL_CHECKS = ['Transitions feel intentional', 'Typography is consistent and readable', 'Pacing holds attention from the first second', 'Nothing important sits under platform controls', 'Audio lands on visible actions', 'Brand colours and logo are correct']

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
  const time = typed.trim() ? Number(typed) : chosen
  return (
    <Dialog open={open} onClose={onClose} title="Choose a cover" width={860}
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
      {frames === null ? <div className="h-48"><Spinner label="Finding moments" /></div>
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
      description={`A page ${business ? 'the client opens' : 'that opens'} in any browser, to pause and leave notes. You send it yourself.`}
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
  const [checks, setChecks] = useState(false)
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
    <article className="rise-in group/row flex items-center gap-3.5 rounded-2xl p-2.5 transition-colors duration-150 hover:bg-raised/50" data-status={job.status} data-job={job.id}>
      <button type="button" aria-label="Preview" disabled={!job.url} onClick={() => setWatch(true)} className="group/still relative h-[70px] w-[112px] shrink-0 overflow-hidden rounded-xl bg-stage">
        <Cover name={job.projectName} className="absolute inset-0 size-full"><span className="font-display text-3xl leading-none">{job.projectName.slice(0, 1)}</span></Cover>
        {job.cover ? <img src={media(job.cover)} alt="" className="absolute inset-0 size-full object-cover" />
          : job.url && PLAYS.test(job.output) && <video src={`${job.url}#t=1`} muted playsInline preload="metadata" aria-hidden className="absolute inset-0 size-full object-cover" />}
        {job.url && <span className="absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/35%)] text-white opacity-0 transition-opacity duration-150 group-hover/still:opacity-100"><Play size={20} fill="currentColor" /></span>}
        {running && <span role="progressbar" aria-label={`Exporting ${job.projectName}`} aria-valuenow={Math.round(job.progress)} aria-valuemin={0} aria-valuemax={100} className="absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/62%)]">
          <svg width="54" height="54" aria-hidden className="absolute -rotate-90"><circle cx="27" cy="27" r="23" fill="none" stroke="oklch(1 0 0 / 18%)" strokeWidth="3" />
            <circle cx="27" cy="27" r="23" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - Math.max(1, job.progress)} style={{ filter: 'drop-shadow(0 0 5px var(--accent))', transition: 'stroke-dashoffset 400ms var(--ease-out-strong)' }} /></svg>
          <span className="tnum text-xs font-semibold text-white"><NumberFlow value={Math.round(job.progress)} suffix="%" /></span>
        </span>}
      </button>
      <div className="min-w-0 flex-1" title={[FORMATS[s.preset].label, s.format.toUpperCase(), s.quality, `${s.fps} fps`, s.resolution === 'double' && '2× upscale', job.size && bytes(job.size)].filter(Boolean).join(' · ')}>
        <button type="button" data-own className="block max-w-full truncate font-medium hover:text-accent" onClick={() => useApp.getState().go('workspace', job.projectId)}>{job.projectName}</button>
        <p className={cx('tnum truncate text-2xs', job.status === 'failed' ? 'text-bad' : 'text-fg-3')}>
          <span role="status" className="sr-only">{job.status}</span>
          {job.status === 'rendering' ? <span data-testid="render-eta">{remainingLabel(renderRemaining(job.progress, job.startedAt)) || job.stage}</span>
            : [s.variant && hookLabel(s.variant), s.shape, job.status === 'completed' ? ago(job.finishedAt ?? job.createdAt) : job.status === 'queued' ? 'Waiting' : job.status === 'failed' ? 'Failed' : 'Stopped', job.delivered && 'delivered'].filter(Boolean).join(' · ')}
        </p>
        {job.error && <p className="selectable mt-1 line-clamp-3 text-2xs break-words text-fg-3" title={job.error}>{job.error}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {running && <IconButton label="Cancel" icon={Square} onClick={() => void attempt(() => api('render.cancel', { id: job.id }))} />}
        {['failed', 'cancelled', 'interrupted'].includes(job.status) && <IconButton label="Retry" icon={RotateCcw} onClick={() => void attempt(() => api('render.retry', { id: job.id }), 'Could not retry')} />}
        {job.qa.length > 0 && worst !== 'pass' && <IconButton label={`${job.qa.filter((q) => q.status === 'pass').length} of ${job.qa.length} checks passed`} icon={QaIcon} className={qaTone} onClick={() => setChecks(true)} />}
        {job.url && <IconButton label="Deliver" icon={PackageCheck} onClick={() => {
          setSeen([]); setBalance(null); setInvoice(true); setDeliver(true)
          if (business) void api('invoices.balance', { projectId: job.projectId }).then(setBalance, () => setBalance(null))
        }} />}
        <Menu trigger={<button type="button" aria-label="More for this export" data-testid={job.url ? 'render-more' : undefined} className="inline-flex size-6.5 items-center justify-center rounded-[8px] text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>}
          items={[
            ...(job.url ? [
              { label: job.cover ? 'Change cover…' : 'Choose cover…', icon: ImageIcon, onSelect: () => setCover(true) },
              { label: 'Make review page…', icon: MessageSquareText, onSelect: () => setReview(true) },
              ...others.map((o) => ({ label: `Compare with ${o.settings.quality}, ${ago(o.finishedAt ?? o.createdAt)}`, icon: Columns2, onSelect: () => setCompare(o) })),
              'separator' as const
            ] : []),
            { label: 'Open folder', icon: FolderOpen, onSelect: () => void attempt(() => api('shell.openPath', { path: job.output.replace(/[\\/][^\\/]+$/, '') }), 'Folder unavailable') },
            ...(job.qa.length ? [{ label: 'Checks', icon: CircleCheck, onSelect: () => setChecks(true) }] : []),
            { label: 'Log', icon: FileText, disabled: job.status === 'queued', onSelect: async () => setLog((await attempt(() => api('render.log', { id: job.id }))) ?? null) }
          ]} />
      </div>
      <Dialog open={checks} onClose={() => setChecks(false)} title="Checks" width={560}>
        <ul className="selectable space-y-1.5 text-xs">
          {job.qa.map((q) => { const [Icon, tone, word] = QA_ICON[q.status]; return (
            <li key={q.label} className="flex items-start gap-2"><Icon size={13} className={cx('mt-0.5 shrink-0', tone)} aria-label={word} /><span className="w-32 shrink-0 text-fg-2">{q.label}</span><span className="min-w-0 break-words text-fg-3">{q.detail}</span></li>
          ) })}
        </ul>
      </Dialog>
      {job.url && <CoverDialog job={job} open={cover} onClose={() => setCover(false)} />}
      {job.url && <ReviewDialog job={job} open={review} onClose={() => setReview(false)} />}
      {compare && <CompareDialog a={compare} b={job} open onClose={() => setCompare(null)} />}
      <Dialog open={log !== null} onClose={() => setLog(null)} title="Log" width={820}>
        <pre className="selectable font-mono text-2xs whitespace-pre-wrap text-fg-2">{log}</pre>
      </Dialog>
      <Dialog open={watch} onClose={() => setWatch(false)} title={job.projectName} width={760}>
        {job.url && <video src={job.url} controls autoPlay className="max-h-[70vh] w-full rounded-md bg-stage" />}
        {s.format === 'mov' && <p className="mt-2 text-xs text-fg-3">MOV may not play here. Open the folder to play it.</p>}
      </Dialog>
      <Dialog open={deliver} onClose={() => setDeliver(false)} title="Deliver this render"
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
          <legend className="label mb-2">Have you looked?</legend>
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
        </div>
        {business && balance && <div className="mt-3 border-t border-line pt-3" data-testid="balance-invoice"><Switch checked={invoice} onChange={setInvoice} label={`Create a draft balance invoice of ${gbp(balance.amount)}`} hint="What is left of the project price after invoices already raised. Due in 14 days, saved as a draft in Finances. Nothing is sent." /></div>}
        {worst === 'fail' && <p className="mt-3 text-xs text-bad">An automated check failed. Fix it and render again.</p>}
      </Dialog>
    </article>
  )
}

/** Every export, newest first, in a sheet over whatever is on screen. */
export function Renders() {
  const open = useApp((s) => s.exportsOpen), renders = useApp((s) => s.renders)
  return (
    <Sheet.Root open={open} onOpenChange={(exportsOpen) => useApp.setState({ exportsOpen })}>
      <Sheet.Portal>
        <Sheet.Backdrop className="scrim fixed inset-0 z-40 bg-[oklch(0_0_0/35%)]" />
        {/* It starts below the title bar, which holds the window's own buttons. */}
        <Sheet.Popup data-testid="exports" className="sheet fixed top-12 right-2 bottom-2 z-50 flex w-[min(480px,calc(100vw-16px))] flex-col overflow-hidden rounded-[20px] border border-[var(--glass-edge)] bg-panel shadow-(--shadow) outline-none">
          <header className="flex items-center justify-between px-6 pt-5 pb-3">
            <Sheet.Title className="font-display text-[32px] leading-none">Exports</Sheet.Title>
            <Sheet.Close aria-label="Close" className="inline-flex size-8 items-center justify-center rounded-full text-fg-3 hover:bg-hover hover:text-fg"><X size={17} /></Sheet.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-4">
            <Quiet value={true}>
              {renders.length ? renders.map((job) => <RenderRow key={job.id} job={job} />) : <Empty icon={Film} title="No exports yet" />}
            </Quiet>
          </div>
        </Sheet.Popup>
      </Sheet.Portal>
    </Sheet.Root>
  )
}
