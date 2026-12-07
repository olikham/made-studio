import { useEffect, useState } from 'react'
import { remainingLabel, renderRemaining } from '@shared/render-time'
import { money } from '@shared/invoice'
import NumberFlow from '@number-flow/react'
import { toast } from 'sonner'
import { CircleCheck, CircleAlert, CircleX, FileText, Film, FolderOpen, PackageCheck, Play, RotateCcw, Square } from 'lucide-react'
import { FORMATS, type RenderJob } from '@shared/types'
import { ago, api, attempt, bytes, cx, duration, useApp } from '../lib'
import { Button, Dialog, Empty, Page, Progress, Switch } from '../ui'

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

export function RenderRow({ job }: { job: RenderJob }) {
  const [log, setLog] = useState<string | null>(null)
  const [watch, setWatch] = useState(false)
  const [deliver, setDeliver] = useState(false)
  const [source, setSource] = useState(false)
  const [seen, setSeen] = useState<string[]>([])
  const [balance, setBalance] = useState<{ amount: number } | null>(null)
  const [invoice, setInvoice] = useState(true)
  const running = job.status === 'rendering' || job.status === 'queued'
  const worst = job.qa.some((q) => q.status === 'fail') ? 'fail' : job.qa.some((q) => q.status === 'warn') ? 'warn' : 'pass'
  const [QaIcon, qaTone] = QA_ICON[worst]
  const s = job.settings
  return (
    <article className="border-b border-line px-4 py-2.5" data-status={job.status}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <button type="button" className="truncate font-medium hover:underline" onClick={() => useApp.getState().go('workspace', job.projectId)}>{job.projectName}</button>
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
            <Button size="sm" icon={PackageCheck} onClick={() => {
              setSeen([]); setBalance(null); setInvoice(true); setDeliver(true)
              void api('invoices.balance', { projectId: job.projectId }).then(setBalance, () => setBalance(null))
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
      <Dialog open={log !== null} onClose={() => setLog(null)} title="Render log" width={820}>
        <pre className="selectable font-mono text-2xs whitespace-pre-wrap text-fg-2">{log}</pre>
      </Dialog>
      <Dialog open={watch} onClose={() => setWatch(false)} title={job.projectName} width={760}>
        {job.url && <video src={job.url} controls autoPlay className="max-h-[70vh] w-full rounded-md bg-stage" />}
        <p className="mt-2 text-xs text-fg-3">{job.settings.format === 'mov' ? 'MOV (ProRes) may not play here. Open the folder to play it in a desktop player.' : ''}</p>
      </Dialog>
      <Dialog open={deliver} onClose={() => setDeliver(false)} title="Deliver this render" description="Copies the video into a new versioned folder under your export directory. Nothing is sent to anyone."
        footer={<>
          <Button variant="ghost" onClick={() => setDeliver(false)}>Cancel</Button>
          <Button variant="primary" disabled={seen.length < VISUAL_CHECKS.length || worst === 'fail'} onClick={async () => {
            const folder = await attempt(() => api('render.deliver', { id: job.id, includeSource: source }), 'Delivery failed')
            if (!folder) return
            setDeliver(false)
            toast.success('Delivery folder created', { description: folder, action: { label: 'Open', onClick: () => void api('shell.openPath', { path: folder }) } })
            if (balance && invoice) {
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
        <div className="mt-4 border-t border-line pt-3"><Switch checked={source} onChange={setSource} label="Include project source files" hint="Only if the client requires them. Agent files and notes are left out." /></div>
        {balance && <div className="mt-3 border-t border-line pt-3" data-testid="balance-invoice"><Switch checked={invoice} onChange={setInvoice} label={`Create a draft balance invoice of ${gbp(balance.amount)}`} hint="What is left of the project price after invoices already raised. Due in 14 days, saved as a draft in Finances. Nothing is sent." /></div>}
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
