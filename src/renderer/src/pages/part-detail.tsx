/** One animation: its two samples side by side, to approve or send back, over the clips it learns from. */
import { useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowUp, Check, CircleAlert, Ellipsis, Film, FolderInput, GraduationCap, LoaderCircle, Pencil, RotateCcw, Square, Trash2 } from 'lucide-react'
import { canLearn, howFar, level, UNCATEGORISED, type ExampleView, type PartsLibrary, type PartView, type Range, type VersionView } from '@shared/parts'
import { ActionEditor, useActionEditor, useEditorName } from '../editors'
import { api, attempt, cx } from '../lib'
import { Button, Dialog, IconButton, Menu, Tip } from '../ui'
import { AddTile, UploadTile } from './parts'
import { at, calm, Clips, Confirm, count, IN_PROGRESS, LearnButton, NameDialog, Ring, round } from './parts-ui'

function Samples({ version }: { version: VersionView }) {
  return (
    <ul aria-label="Samples" className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-5">
      {version.samples.map((s, i) => {
        const close = s.close && (version.exampleIds.length === 1 ? 'Close to its only example. Add more to get variety.' : `Still quite close to ${s.close}.`)
        return (
          <li key={i} data-testid="sample" className="appear relative min-w-0">
            {s.video ? <Clips clips={[{ src: s.video }]} label={s.name} mode="auto" className="[&>figure]:rounded-2xl" /> : <div className="flex aspect-video items-center justify-center rounded-2xl bg-stage text-xs text-fg-3">This sample’s video is missing.</div>}
            {close && <Tip label={close}><span role="img" aria-label={close} tabIndex={0} className="absolute top-3 left-3 flex size-6 items-center justify-center rounded-full bg-[oklch(0_0_0/65%)] text-warn"><CircleAlert size={14} /></span></Tip>}
          </li>
        )
      })}
    </ul>
  )
}

/** Approve the samples, or say in one line what is wrong and get two new ones. */
function Decide({ part }: { part: PartView }) {
  const [note, setNote] = useState(''), [busy, setBusy] = useState<'yes' | 'no' | null>(null), samples = useActionEditor('learn')
  const approve = async () => { setBusy('yes'); await attempt(() => api('parts.approve', { id: part.id }), 'Not approved'); setBusy(null) }
  const back = async () => {
    if (!note.trim() || busy || !samples.ready) return
    const editorId = await samples.start()
    if (!editorId) return
    setBusy('no')
    if (await attempt(() => api('parts.note', { id: part.id, note, editorId }), 'Not sent')) setNote('')
    setBusy(null)
  }
  return (
    <div className="mx-auto flex w-full max-w-[860px] items-center gap-3">
      <div className="glass flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl py-1.5 pr-1.5 pl-4 focus-within:shadow-[0_0_0_1.5px_var(--accent)]">
        <textarea aria-label="What should change?" placeholder="What should change?" rows={1} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void back() } }}
          className="field-sizing-content max-h-32 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-sm outline-none placeholder:text-fg-3" />
        {note.trim() && <><ActionEditor choice={samples} /><button type="button" aria-label="Send back" title="Makes two new samples" disabled={!!busy || !samples.ready} onClick={() => void back()} className={cx(round, 'size-9 shrink-0 bg-fg text-chrome')}>{busy === 'no' ? <LoaderCircle size={16} className="spin" /> : <ArrowUp size={17} />}</button></>}
      </div>
      <button type="button" disabled={!!busy} onClick={() => void approve()} className="inline-flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-accent px-6 font-semibold text-on-accent shadow-[0_18px_50px_-18px_var(--accent)] transition-transform duration-150 ease-out-strong hover:-translate-y-0.5 active:scale-[0.97] disabled:opacity-60">
        {busy === 'yes' ? <LoaderCircle size={17} className="spin" /> : <Check size={17} strokeWidth={2.5} />}Approve
      </button>
    </div>
  )
}

const UNIT: Record<Range['unit'], string> = { s: 's', frames: ' frames', x: '×', px: 'px', '%': '%', 'chars/s': ' letters a second', deg: '°' }
const spread = (r: Range) => r.low === r.high ? `${r.low}${UNIT[r.unit]}` : `${r.low} to ${r.high}${UNIT[r.unit]}`
const List = ({ title, items }: { title: string; items: ReactNode[] }) => items.length ? (
  <div><h4 className="label mb-1.5">{title}</h4><ul className="flex flex-col gap-1.5">{items.map((x, i) => <li key={i} className="text-fg-2">{x}</li>)}</ul></div>
) : null

/** Kept for those who want it: the rules and numbers behind the animation, and the notes it must follow. */
function Learnt({ part, version }: { part: PartView; version: VersionView | null }) {
  const l = version?.learnt
  return (
    <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
      <List title="Your notes" items={part.notes.map((n) => n.text)} />
      {l && <>
        <List title="Always there" items={l.always} />
        {l.options.length > 0 && <div><h4 className="label mb-1.5">How it varies</h4><dl className="flex flex-col gap-2">{l.options.map((o) => <div key={o.moment}><dt className="font-medium">{o.moment}</dt><dd className="text-fg-2">{o.ways.join(' · ')}</dd></div>)}</dl></div>}
        <div>
          <h4 className="label mb-1.5">Typical timings</h4>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {[{ name: 'Whole length', value: l.length.low === l.length.high ? at(l.length.low) : `${at(l.length.low).slice(0, -1)} to ${at(l.length.high)}` }, ...l.ranges.map((r) => ({ name: r.name, value: spread(r) }))]
              .map((r) => <div key={r.name} className="contents"><dt className="min-w-0 text-fg-2">{r.name}</dt><dd className="text-right tnum">{r.value}</dd></div>)}
          </dl>
        </div>
        <List title="What makes it good" items={l.quality} />
      </>}
    </div>
  )
}

const SAYS: Record<ExampleView['status'], string> = { waiting: 'not learnt yet', measuring: 'being measured', rebuilding: 'being rebuilt', good: 'learnt', weak: 'weaker example', failed: 'could not be rebuilt' }

/** One clip it learns from. Opens to show the original beside the rebuild, and why a weak one is weak. */
function Example({ part, example, parts }: { part: PartView; example: ExampleView; parts: PartView[] }) {
  const [open, setOpen] = useState(false), [removing, setRemoving] = useState(false), video = useRef<HTMLVideoElement>(null), learn = useActionEditor('learn')
  const id = { id: part.id, exampleId: example.id }, others = parts.filter((p) => p.id !== part.id), bad = example.status === 'failed' || example.status === 'weak', working = example.status === 'measuring' || example.status === 'rebuilding'
  const tryAgain = async () => { const editorId = await learn.start(); if (editorId && (await attempt(async () => { await api('parts.retry', { ...id, editorId }); return true }))) setOpen(false) }
  return (
    <li data-testid="example" data-status={example.status} className="min-w-0" onMouseEnter={() => { if (!calm()) void video.current?.play().catch(() => null) }} onMouseLeave={() => video.current?.pause()}>
      <button type="button" aria-label={`${example.what}, ${SAYS[example.status]}`} onClick={() => setOpen(true)} className="lit-hover relative block aspect-video w-full overflow-hidden rounded-xl bg-stage outline-offset-4">
        {example.clip ? <video ref={video} src={`${example.clip}#t=0.5`} poster={example.poster ?? undefined} muted loop playsInline preload="metadata" aria-hidden className="size-full object-cover" /> : <span className="flex size-full items-center justify-center text-fg-4"><Film size={18} /></span>}
        {working && <span className="absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/48%)]"><span className="spin flex"><Ring value={0.22} /></span></span>}
        {bad && <span className="absolute top-2 left-2 flex size-5 items-center justify-center rounded-full bg-[oklch(0_0_0/65%)] text-warn"><CircleAlert size={12} /></span>}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={example.what} width={900} footer={<>
        <Menu align="start" trigger={<button type="button" aria-label={`Options for ${example.what}`} className="inline-flex size-7 items-center justify-center rounded-md text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>} items={[
          ...others.map((p) => ({ label: `Move to ${p.name}`, icon: FolderInput, onSelect: () => void attempt(() => api('parts.exampleMove', { ...id, to: p.id }), 'Not moved') })),
          ...(others.length ? ['separator' as const] : []),
          { label: 'Remove', icon: Trash2, danger: true, onSelect: () => setRemoving(true) }
        ]} />
        <span className="flex-1" />
        {bad && <><ActionEditor choice={learn} /><Button variant="primary" icon={RotateCcw} disabled={!learn.ready} onClick={() => void tryAgain()}>Try again</Button></>}
      </>}>
        <div className="flex flex-col gap-3">
          {example.clip && <Clips mode="auto" label={example.what} clips={[{ src: example.clip, poster: example.poster, caption: 'Original' }, ...(example.rebuild && !IN_PROGRESS.has(example.status) ? [{ src: example.rebuild, caption: 'Rebuilt' }] : [])]} />}
          {bad && <p className="text-fg-2">{example.status === 'weak' ? 'Weaker example. ' : 'Could not be rebuilt. '}{example.reason}</p>}
          {example.fontNote && <p className="text-xs text-fg-3">{example.fontNote}</p>}
        </div>
      </Dialog>
      <Confirm open={removing} onClose={() => setRemoving(false)} title="Remove this clip?" action="Remove" onYes={() => attempt(() => api('parts.exampleRemove', id), 'Not removed')}>It goes to the Recycle Bin. {part.name} keeps what it has learnt until it learns again.</Confirm>
    </li>
  )
}

export function PartDetail({ part, library, adding, onAdd, onReview, onBack }: { part: PartView; library: PartsLibrary; adding: boolean; onAdd: () => void; /** Opens a video added for this animation. */ onReview: (uploadId: string) => void; onBack: () => void }) {
  const [dialog, setDialog] = useState<'rename' | 'delete' | 'learnt' | null>(null), [busy, setBusy] = useState(false), learn = useActionEditor('learn'), name = useEditorName(part.editorId, 'an editor')
  const version = part.draft ?? part.approved, uploads = library.uploads.filter((u) => u.partId === part.id), working = library.progress?.partId === part.id
  const stuck = library.queue.stuck.some((s) => s.editorId === part.editorId), ready = canLearn(part), trained = level(part)
  const run = async (work: () => Promise<unknown>) => { setBusy(true); const done = await attempt(work); setBusy(false); return done !== undefined }
  const again = async () => { const editorId = await learn.start(); if (editorId) await attempt(() => api('parts.retry', { id: part.id, editorId })) }
  const says = working ? library.progress?.detail || `Learning with ${name}` : library.queue.paused ? 'Paused' : stuck ? `Waiting for ${name}` : `Waiting its turn with ${name}`
  return (
    <div data-testid="part-detail" className="flex flex-col gap-6 px-6 pt-4 pb-8">
      <header className="flex min-h-9 flex-wrap items-center gap-3">
        <IconButton label="Back to all animations" icon={ArrowLeft} onClick={onBack} autoFocus />
        <h2 data-own title={part.examples.length ? `${count(part.examples.length, 'clip')} · ${trained.label}` : undefined} className="min-w-32 flex-1 truncate text-xl font-semibold tracking-[-0.015em]">{part.name}</h2>
        {part.learnAt ? (
          <span className="flex items-center gap-2">
            <Tip label={says}><span role="status" aria-label={says} tabIndex={0} className="flex rounded-full"><Ring value={howFar(part, library.progress)} size={28} /></span></Tip>
            <IconButton label="Stop" icon={Square} disabled={busy} onClick={() => void run(() => api('parts.learn', { id: part.id, on: false }))} />
          </span>
        ) : ready && !part.error && <><ActionEditor choice={learn} /><LearnButton part={part} /></>}
        <Menu trigger={<button type="button" aria-label="Options" className="inline-flex size-7 items-center justify-center rounded-md text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>} items={[
          { label: 'Name and category', icon: Pencil, onSelect: () => setDialog('rename') },
          ...(version || part.notes.length ? [{ label: 'What it learnt', icon: GraduationCap, onSelect: () => setDialog('learnt') }] : []),
          'separator', { label: 'Delete', icon: Trash2, danger: true, onSelect: () => setDialog('delete') }
        ]} />
      </header>

      {part.error && <div role="alert" className="flex items-center gap-3 rounded-2xl bg-warn-soft px-4 py-3"><CircleAlert size={15} className="shrink-0 text-warn" /><span className="min-w-0 flex-1 text-xs">{part.error}</span><ActionEditor choice={learn} /><Button icon={RotateCcw} disabled={!learn.ready} onClick={() => void again()}>Try again</Button></div>}
      {version && <Samples version={version} />}
      {part.draft && <Decide key={part.draft.id} part={part} />}

      <ul aria-label="Clips it learns from" className={cx('grid gap-4', version ? 'grid-cols-[repeat(auto-fill,minmax(180px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(250px,1fr))]')}>
        <AddTile quiet busy={adding} onClick={onAdd} />
        {uploads.map((u, i) => <UploadTile key={u.id} upload={u} index={i} onReview={() => onReview(u.id)} />)}
        {part.examples.map((e) => <Example key={e.id} part={part} example={e} parts={library.parts} />)}
      </ul>

      <NameDialog open={dialog === 'rename'} title="Name and category" action="Save" start={{ name: part.name, category: part.category }} categories={library.categories} onClose={() => setDialog(null)}
        onSave={(next, category) => run(() => api('parts.update', { id: part.id, patch: { name: next, category: category || UNCATEGORISED } }))} />
      <Dialog open={dialog === 'learnt'} onClose={() => setDialog(null)} title="What it learnt" width={820}><Learnt part={part} version={version} /></Dialog>
      {/* The list is read again once it has gone, which closes this page. */}
      <Confirm open={dialog === 'delete'} title={`Delete ${part.name}?`} action="Delete" onClose={() => setDialog(null)} onYes={() => attempt(() => api('parts.remove', { id: part.id }), 'Not deleted')}>
        It goes to the Recycle Bin{part.examples.length ? ` with its ${count(part.examples.length, 'clip')}` : ''}.
      </Confirm>
    </div>
  )
}
