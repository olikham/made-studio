/** One part: samples waiting for a decision, what it learnt, the examples it learnt from and the user's notes. */
import { useState, type ReactNode } from 'react'
import { ArrowLeft, Check, CircleAlert, Ellipsis, FolderInput, LoaderCircle, MessageSquare, Pencil, Plus, RotateCcw, Square, Trash2 } from 'lucide-react'
import { canLearn, level, toRebuild, UNCATEGORISED, usable, type ExampleView, type PartsLibrary, type PartView, type Range, type VersionView } from '@shared/parts'
import { ActionEditor, useActionEditor, useEditorName, type ActionChoice } from '../editors'
import { api, attempt, cx } from '../lib'
import { Button, Dialog, Field, IconButton, Menu, Select, Textarea } from '../ui'
import { at, Clips, Confirm, count, IN_PROGRESS, LearnButton, NameDialog } from './parts-ui'

function Block({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return <section aria-label={title} className="border-t border-line px-5 py-5"><div className="mb-3 flex min-h-6 items-center justify-between gap-3"><h3 className="text-base font-semibold tracking-[-0.01em]">{title}</h3>{aside}</div>{children}</section>
}

function Samples({ version }: { version: VersionView }) {
  return (
    <ul className="grid gap-5 md:grid-cols-2">
      {version.samples.map((s, i) => (
        <li key={i} data-testid="sample" className="min-w-0">
          {s.video ? <Clips clips={[{ src: s.video }]} label={s.name} mode="auto" /> : <div className="flex aspect-video items-center justify-center rounded-lg bg-stage text-xs text-fg-3">This sample’s video is missing.</div>}
          <p className="mt-2 font-medium">{s.name}</p>
          {s.idea && <p className="text-xs text-fg-2">{s.idea}</p>}
          {s.close && <p className="mt-1 text-xs text-warn">{version.exampleIds.length === 1 ? 'Close to its only example. Add more to get variety.' : `Still quite close to ${s.close}.`}</p>}
        </li>
      ))}
    </ul>
  )
}

const UNIT: Record<Range['unit'], string> = { s: 's', frames: ' frames', x: '×', px: 'px', '%': '%', 'chars/s': ' letters a second', deg: '°' }
const spread = (r: Range) => r.low === r.high ? `${r.low}${UNIT[r.unit]}` : `${r.low} to ${r.high}${UNIT[r.unit]}`

function Learnt({ version }: { version: VersionView }) {
  const l = version.learnt, List = ({ title, items }: { title: string; items: string[] }) => items.length ? (
    <div><h4 className="label mb-1.5">{title}</h4><ul className="flex flex-col gap-1.5">{items.map((x) => <li key={x} className="text-fg-2">{x}</li>)}</ul></div>
  ) : null
  return (
    <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
      <List title="Always there" items={l.always} />
      {l.options.length > 0 && (
        <div><h4 className="label mb-1.5">How it varies</h4><dl className="flex flex-col gap-2">{l.options.map((o) => <div key={o.moment}><dt className="font-medium">{o.moment}</dt><dd className="text-fg-2">{o.ways.join(' · ')}</dd></div>)}</dl></div>
      )}
      <div>
        <h4 className="label mb-1.5">Typical timings</h4>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          {[{ name: 'Whole length', value: l.length.low === l.length.high ? at(l.length.low) : `${at(l.length.low).slice(0, -1)} to ${at(l.length.high)}` }, ...l.ranges.map((r) => ({ name: r.name, value: spread(r) }))]
            .map((r) => <div key={r.name} className="contents"><dt className="min-w-0 text-fg-2">{r.name}</dt><dd className="text-right tnum">{r.value}</dd></div>)}
        </dl>
      </div>
      <List title="What makes it good" items={l.quality} />
    </div>
  )
}

const DOING: Partial<Record<ExampleView['status'], string>> = { measuring: 'Being measured', rebuilding: 'Being rebuilt' }

function Example({ part, example, parts, learn }: { part: PartView; example: ExampleView; parts: PartView[]; learn: ActionChoice }) {
  const [removing, setRemoving] = useState(false), id = { id: part.id, exampleId: example.id }, others = parts.filter((p) => p.id !== part.id)
  const tryAgain = async () => { const editorId = await learn.start(); if (editorId) await attempt(() => api('parts.retry', { ...id, editorId })) }
  const bad = example.status === 'failed' || example.status === 'weak'
  return (
    <li data-testid="example" data-status={example.status} className="grid gap-x-5 gap-y-3 border-b border-line py-4 first:pt-0 last:border-0 last:pb-0 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Clips mode="hover" label={example.what} clips={[{ src: example.clip, poster: example.poster, caption: 'Original' }, ...(example.rebuild && !IN_PROGRESS.has(example.status) ? [{ src: example.rebuild, caption: 'Rebuilt' }] : [])]} className={cx(!example.rebuild && 'max-w-[50%]')} />
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{example.what}</p>
          <p className="truncate text-xs text-fg-3 tnum">{at(example.duration)} from {example.from}</p>
          <p className={cx('mt-2 flex items-center gap-1.5 text-xs', bad ? 'text-warn' : 'text-fg-2')}>
            {IN_PROGRESS.has(example.status) ? <>{example.status !== 'waiting' && <LoaderCircle size={12} className="spin" />}{DOING[example.status] ?? (toRebuild(part).some((e) => e.id === example.id) ? 'Waiting its turn' : 'Not learnt yet')}</> : bad ? <><CircleAlert size={12} className="shrink-0" />{example.status === 'weak' ? 'Weaker example' : 'Could not be rebuilt'}</> : <><Check size={12} className="shrink-0 text-ok" />Learnt closely</>}
          </p>
          {example.reason && <p className="mt-1 line-clamp-6 text-xs text-fg-3" title={example.reason}>{example.reason}</p>}
          {example.fontNote && <p className="mt-1 text-xs text-fg-3">{example.fontNote}</p>}
          {bad && <Button size="sm" icon={RotateCcw} className="mt-2.5" disabled={!learn.ready} onClick={() => void tryAgain()}>Try again</Button>}
        </div>
        <Menu trigger={<button type="button" aria-label={`Options for ${example.what}`} className="inline-flex size-6.5 shrink-0 items-center justify-center rounded-md text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>} items={[
          ...others.map((p) => ({ label: `Move to ${p.name}`, icon: FolderInput, onSelect: () => void attempt(() => api('parts.exampleMove', { ...id, to: p.id }), 'Not moved') })),
          ...(others.length ? ['separator' as const] : []),
          { label: 'Remove', icon: Trash2, danger: true, onSelect: () => setRemoving(true) }
        ]} />
      </div>
      <Confirm open={removing} onClose={() => setRemoving(false)} title="Remove this example?" action="Remove" onYes={() => attempt(() => api('parts.exampleRemove', id), 'Not removed')}>Its files go to the Recycle Bin. {part.name} keeps what it has learnt until it learns again.</Confirm>
    </li>
  )
}

export function PartDetail({ part, library, references, adding, onAdd, onBack }: { part: PartView; library: PartsLibrary; /** Videos added for this part that still wait to be chosen from. */ references: ReactNode; adding: boolean; onAdd: () => void; onBack: () => void }) {
  const [dialog, setDialog] = useState<'rename' | 'delete' | 'back' | null>(null), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const version = part.draft ?? part.approved, learn = useActionEditor('learn'), samples = useActionEditor('learn'), name = useEditorName(part.editorId, 'an editor')
  const stuck = library.queue.stuck.some((s) => s.editorId === part.editorId)
  const again = async () => { const editorId = await learn.start(); if (editorId) await attempt(() => api('parts.retry', { id: part.id, editorId })) }
  const sendBack = async () => { const editorId = await samples.start(); if (editorId && await run(() => api('parts.note', { id: part.id, note, editorId }))) setDialog(null) }
  const working = library.progress?.partId === part.id, left = toRebuild(part).length + (working && library.progress?.exampleId ? 1 : 0), fresh = part.examples.filter((e) => e.status === 'waiting').length
  const run = async (work: () => Promise<unknown>) => { setBusy(true); const done = await attempt(work); setBusy(false); return done !== undefined }
  return (
    <div data-testid="part-detail">
      <header className="flex flex-wrap items-center gap-3 px-5 py-4">
        <IconButton label="Back to all parts" icon={ArrowLeft} onClick={onBack} autoFocus />
        <div className="min-w-48 flex-1"><h2 className="truncate text-xl font-semibold tracking-[-0.015em]">{part.name}</h2><p className="text-xs text-fg-3 tnum">{part.examples.length ? `${count(part.examples.length, 'example')} · ${level(part).label}` : 'No examples yet'}</p></div>
        <Select label="Category" className="w-44" value={part.category} onChange={(category) => void attempt(() => api('parts.update', { id: part.id, patch: { category } }), 'Not moved')} options={[...library.categories, UNCATEGORISED].map((c) => ({ value: c, label: c }))} />
        <ActionEditor choice={learn} label="Learn with" />
        <Button icon={Plus} busy={adding} onClick={onAdd}>Add references</Button>
        <Menu trigger={<button type="button" aria-label="Part options" className="inline-flex size-7 items-center justify-center rounded-md text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>} items={[
          { label: 'Rename', icon: Pencil, onSelect: () => setDialog('rename') }, 'separator', { label: 'Delete', icon: Trash2, danger: true, onSelect: () => setDialog('delete') }
        ]} />
      </header>

      {part.error ? (
        <div role="alert" className="flex items-center gap-3 border-t border-line bg-warn-soft px-5 py-3"><CircleAlert size={15} className="shrink-0 text-warn" /><span className="min-w-0 flex-1 text-xs">It could not learn from these examples. {part.error}</span><Button size="sm" icon={RotateCcw} disabled={!learn.ready} onClick={() => void again()}>Try again</Button></div>
      ) : (part.learnAt || canLearn(part)) && (
        <div className="flex items-center gap-3 border-t border-line px-5 py-3">
          <p role="status" className="min-w-0 flex-1 text-xs text-fg-2">
            {!part.learnAt ? fresh ? `${count(fresh, 'new example')} to learn from, about 20 minutes${fresh > 1 ? ' each' : ''}.` : 'Its examples have changed since it last learnt.'
              : !working ? stuck ? `Waiting for ${name}. All parts shows why, and lets you choose another editor.` : `Waiting its turn with ${name}.` : left ? `${name} is rebuilding its examples, ${left} to go.` : library.progress?.detail || 'Learning from its examples'}
          </p>
          {part.learnAt ? <Button icon={Square} busy={busy} onClick={() => void run(() => api('parts.learn', { id: part.id, on: false }))}>Stop</Button> : <LearnButton part={part} />}
        </div>
      )}
      {!part.error && !part.learnAt && part.stale && part.examples.length > 0 && part.examples.every((e) => e.status === 'failed') && <p role="status" className="border-t border-line px-5 py-3 text-xs text-fg-2">None of its examples could be rebuilt, so there is nothing to learn from yet.</p>}
      {references && <Block title="References">{references}</Block>}

      {part.draft && (
        <Block title="Samples to approve" aside={<div className="flex gap-2"><Button icon={MessageSquare} disabled={busy} onClick={() => { setNote(''); setDialog('back') }}>Send back</Button><Button variant="primary" icon={Check} busy={busy} onClick={() => void run(() => api('parts.approve', { id: part.id }))}>Approve</Button></div>}>
          <Samples version={part.draft} />
        </Block>
      )}
      {!part.draft && part.approved && <Block title="Approved samples"><Samples version={part.approved} /></Block>}
      {version && <Block title="What it learnt"><Learnt version={version} /></Block>}
      <Block title="Examples">
        {part.examples.length ? <ul>{part.examples.map((e) => <Example key={e.id} part={part} example={e} parts={library.parts} learn={learn} />)}</ul> : <p className="text-xs text-fg-3">Add references to teach it.</p>}
      </Block>
      {part.notes.length > 0 && <Block title="Your notes"><p className="mb-2 text-xs text-fg-3">Every later version follows these.</p><ul className="flex flex-col gap-1.5">{part.notes.map((n) => <li key={n.at} className="text-fg-2">{n.text}</li>)}</ul></Block>}

      <NameDialog open={dialog === 'rename'} title="Rename part" action="Rename" start={{ name: part.name }} onClose={() => setDialog(null)} onSave={(name) => run(() => api('parts.update', { id: part.id, patch: { name } }))} />
      {/* The list is read again once it has gone, which closes this page. */}
      <Confirm open={dialog === 'delete'} title={`Delete ${part.name}?`} action="Delete" onClose={() => setDialog(null)} onYes={() => attempt(() => api('parts.remove', { id: part.id }), 'Not deleted')}>
        The part and {part.examples.length ? `its ${count(part.examples.length, 'example')}` : 'everything in it'} go to the Recycle Bin.
      </Confirm>
      <Dialog open={dialog === 'back'} onClose={() => setDialog(null)} title="What should change?" description="Two new samples are made, and this is kept as a rule for the part." width={440}
        footer={<><ActionEditor choice={samples} /><span className="flex-1" /><Button onClick={() => setDialog(null)}>Cancel</Button><Button variant="primary" busy={busy} disabled={!note.trim() || !samples.ready} onClick={() => void sendBack()}>Send back</Button></>}>
        <Field label="Your note"><Textarea autoFocus rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The cursor should arrive faster, and the box should feel lighter." /></Field>
      </Dialog>
    </div>
  )
}
