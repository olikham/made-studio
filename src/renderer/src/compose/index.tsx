/**
 * Composing a video: animations on the left, the picture in the middle, the look beside it, the scenes below.
 * The full editor, with its tracks and conversation, is behind Fine-tune.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import { ArrowLeft, ArrowUp, CircleAlert, Plus, RefreshCw, SlidersHorizontal, Square, Trash2, Upload, WandSparkles } from 'lucide-react'
import { takeOf, wordsOf, type ComposeView, type SceneView, type Spot, type Word } from '@shared/compose'
import type { Project } from '@shared/types'
import { ActionEditor } from '../editors'
import { api, cx, useApp } from '../lib'
import { Button, Dialog, IconButton, Textarea } from '../ui'
import { Preview } from '../workspace/preview'
import { ProjectName } from '../workspace/project-name'
import { useWork } from '../workspace/store'
import { LookStrip } from './look'
import { Strip } from './strip'
import { Tray } from './tray'
import { useCompose, type Compose } from './use-compose'

const clock = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`

/** A word being changed. Enter or clicking away keeps it, Escape does not. */
function WordInput({ word, onSave, onClose, className, focus }: { word: Word; onSave: (v: string) => void; onClose?: () => void; className?: string; focus?: boolean }) {
  const [value, setValue] = useState(word.value), dropped = useRef(false)
  useEffect(() => setValue(word.value), [word.value])
  return (
    <input data-own aria-label={word.label} title={word.label} value={value} maxLength={300} autoFocus={focus} onFocus={(e) => focus && e.currentTarget.select()} onChange={(e) => setValue(e.target.value)}
      onBlur={() => { if (!dropped.current && value !== word.value) onSave(value); dropped.current = false; onClose?.() }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.preventDefault(); dropped.current = true; setValue(word.value); e.currentTarget.blur() } }}
      className={cx('rounded-lg bg-field px-3 text-sm outline-none transition-shadow duration-150 focus:shadow-[0_0_0_1.5px_var(--accent)]', className)} />
  )
}

/** The words of the picture, outlined where they are. Clicking one changes it there. */
function Words({ c }: { c: Compose }) {
  const { playing, ready, version, time } = useWork(), [spots, setSpots] = useState<Spot[]>([]), [editing, setEditing] = useState<string | null>(null)
  useEffect(() => {
    if (playing || !ready) { setSpots([]); setEditing(null); return }
    let live = true
    // The picture settles a moment after the playhead does.
    const timer = setTimeout(() => void api('compose.spots', { projectId: c.project.id }).then((s) => { if (live) setSpots(s) }, () => {}), 220)
    return () => { live = false; clearTimeout(timer) }
  }, [playing, ready, version, time, c.project.id])
  const save = (s: Spot, value: string) => void c.run({ do: 'words', sceneId: s.sceneId, words: { [s.wordId]: value } })
  return (
    <div data-testid="spots" className="absolute inset-0" onClick={(e) => { if (e.target === e.currentTarget) { const at = c.places.find((p) => time < p.start + p.length) ?? c.places.at(-1); if (at && at.scene.id !== c.selected) c.select(at.scene.id) } }}>
      {spots.map((s, i) => {
        const scene = c.view.scenes.find((x) => x.id === s.sceneId), word = scene && wordsOf(scene).find((w) => w.id === s.wordId), id = `${s.sceneId}.${s.wordId}.${i}`
        if (!word || scene.making?.state === 'making') return null
        const box = { left: `calc(${s.x * 100}% - 10px)`, top: `calc(${s.y * 100}% - 6px)`, width: `calc(${s.w * 100}% + 20px)`, height: `calc(${s.h * 100}% + 12px)` }
        return editing === id
          ? <div key={id} className="@container-size absolute z-10 flex items-center justify-center" style={box}><WordInput word={word} focus onSave={(v) => save(s, v)} onClose={() => setEditing(null)}
              className="h-full min-h-11 w-full min-w-56 shrink-0 !rounded-xl !bg-panel text-center !text-[clamp(16px,42cqh,72px)] font-semibold shadow-[0_0_0_2px_var(--accent),0_20px_60px_-20px_var(--accent)]" /></div>
          : <button key={id} type="button" aria-label={`Change “${word.value}”`} onClick={() => { if (c.selected !== s.sceneId) c.select(s.sceneId); setEditing(id) }} style={box}
              className={cx('absolute cursor-text rounded-xl border-2 transition-[border-color,background-color] duration-150 hover:border-accent hover:bg-accent/10', c.selected === s.sceneId ? 'border-accent/55' : 'border-transparent')} />
      })}
    </div>
  )
}

/** A small box to type into, from an icon. */
function Ask({ icon: Icon, label, onSend }: { icon: typeof RefreshCw; label: string; onSend: (text: string) => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState('')
  const send = () => { if (!text.trim()) return; onSend(text.trim()); setText(''); setOpen(false) }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<IconButton label={label} icon={Icon} side="top" className={round} />} />
      <Popover.Portal><Popover.Positioner side="top" sideOffset={12} className="z-50">
        <Popover.Popup className="pop flex w-80 items-center gap-1.5 rounded-full bg-panel p-1.5 pl-4 shadow-(--shadow) outline-none">
          <Popover.Title className="sr-only">{label}</Popover.Title>
          <input aria-label={label} autoFocus value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); send() } }} className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none" />
          <button type="button" aria-label="Send" disabled={!text.trim()} onClick={send} className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-opacity duration-150 disabled:opacity-35"><ArrowUp size={16} strokeWidth={2.25} /></button>
        </Popover.Popup>
      </Popover.Positioner></Popover.Portal>
    </Popover.Root>
  )
}
const round = '!size-9 !rounded-full'

/** The chosen scene: its words, its versions and what can be asked for. */
function SceneBar({ c, scene }: { c: Compose; scene: SceneView }) {
  const words = wordsOf(scene), take = takeOf(scene), making = scene.making, busy = making?.state === 'making' || making?.state === 'waiting'
  const fault = making?.state === 'failed' ? making.detail : scene.problem
  // Once there is a real version, the stand-in is only noise.
  const takes = scene.takes.filter((t) => !t.standIn || t.id === scene.take || scene.takes.length === 1)
  const save = (id: string, value: string) => void c.run({ do: 'words', sceneId: scene.id, words: { [id]: value } })
  return (
    <div className="glass rise flex max-w-full items-center gap-1.5 rounded-[22px] p-1.5" data-testid="scene-bar" role="group" aria-label={scene.name}>
      {words.length > 0 && <div className="no-scrollbar flex min-w-0 gap-1.5 overflow-x-auto pl-0.5">{words.map((w) => <WordInput key={`${scene.id}.${w.id}`} word={w} onSave={(v) => save(w.id, v)} className="field-sizing-content h-9 max-w-64 min-w-20 shrink-0 !rounded-2xl" />)}</div>}
      {takes.length > 1 && <div role="radiogroup" aria-label="Versions" className="flex items-center gap-1 px-1.5">
        {takes.map((t, i) => <button key={t.id} type="button" role="radio" aria-checked={t.id === take?.id} aria-label={`Version ${i + 1}`} title={t.idea || undefined} onClick={() => void c.run({ do: 'take', sceneId: scene.id, takeId: t.id })}
          className={cx('tnum flex size-7 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-150', t.id === take?.id ? 'bg-accent text-on-accent' : 'bg-hover text-fg-2 hover:text-fg')}>{i + 1}</button>)}
      </div>}
      {(fault || take?.close) && !busy && <Popover.Root>
        <Popover.Trigger aria-label={fault ? 'What is wrong' : 'Too close to an example'} className={cx('flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-hover', fault ? 'text-bad' : 'text-warn')}><CircleAlert size={17} /></Popover.Trigger>
        <Popover.Portal><Popover.Positioner side="top" sideOffset={12} className="z-50"><Popover.Popup className="pop flex max-w-96 flex-col items-start gap-3 rounded-2xl bg-panel p-4 shadow-(--shadow) outline-none">
          <Popover.Title className="selectable text-sm">{fault || `This looks a lot like “${take!.close}”.`}</Popover.Title>
          <Popover.Close render={<Button variant="primary" />} onClick={() => void (making?.state === 'failed' ? c.make(scene.id, take?.standIn ? 'first' : 'another') : fault ? c.make(scene.id, 'change', `Fix this fault: ${fault}`) : c.make(scene.id, 'another'))}>{making?.state === 'failed' ? 'Try again' : fault ? 'Fix it' : 'Another version'}</Popover.Close>
        </Popover.Popup></Popover.Positioner></Popover.Portal>
      </Popover.Root>}
      {busy ? <IconButton label="Stop" icon={Square} side="top" className={round} onClick={() => void c.run({ do: 'stop', sceneId: scene.id })} /> : <>
        <IconButton label={take?.standIn ? 'Make this scene' : 'Another version'} icon={RefreshCw} side="top" className={round} onClick={() => void c.make(scene.id, take?.standIn ? 'first' : 'another')} />
        {!take?.standIn && <Ask icon={WandSparkles} label="Change it" onSend={(note) => void c.make(scene.id, 'change', note)} />}
      </>}
      <IconButton label="Remove" keys="Del" icon={Trash2} side="top" className={round} onClick={() => void c.remove(scene.id)} />
    </div>
  )
}

/** A scene in the user's words. Left empty, the editor decides. */
function Describe({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (ask: string) => void }) {
  const [text, setText] = useState('')
  const add = () => { onAdd(text.trim()); setText(''); onClose() }
  return (
    <Dialog open={open} onClose={onClose} title="What happens?" width={520} footer={<Button variant="primary" icon={text.trim() ? Plus : WandSparkles} onClick={add}>{text.trim() ? 'Add' : 'Surprise me'}</Button>}>
      <Textarea aria-label="What happens?" autoFocus rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add() }} />
    </Dialog>
  )
}

export function Composer({ project, view, setView, onFineTune, onExport, children }: { project: Project; view: ComposeView; setView: (v: ComposeView) => void; onFineTune: () => void; onExport: () => void; children?: ReactNode }) {
  const c = useCompose(project, view, setView), { scene } = c, [describing, setDescribing] = useState(false), describe = () => setDescribing(true), empty = !view.scenes.length
  // Compose sits on the sky like the other pages; the full editor does not.
  useEffect(() => { useApp.setState({ composing: true }); return () => useApp.setState({ composing: false }) }, [])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!c.selected || (e.target as HTMLElement).closest('input, textarea, [role="dialog"], [role="menu"]')) return
      if (e.key === 'Delete') { e.preventDefault(); void c.remove(c.selected) } else if (e.key === 'Escape') c.select(null)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  return (
    <div data-testid="compose" className="flex h-full min-h-0 flex-col gap-2 pl-2">
      <header className="flex h-12 shrink-0 items-center gap-2.5 pr-0.5 pl-0.5">
        <IconButton label="Back to Home" icon={ArrowLeft} onClick={() => useApp.getState().go('home')} />
        <span data-own className="min-w-0"><ProjectName project={project} title={`${project.width}×${project.height} · ${project.fps} fps`} /></span>
        <span className="flex-1" />
        {!empty && <span className="tnum px-1 text-sm text-fg-3">{clock(view.duration)}</span>}
        <ActionEditor choice={c.choice} />
        <IconButton label="Fine-tune" icon={SlidersHorizontal} onClick={onFineTune} className="!size-8" />
        <Button variant="primary" size="lg" icon={Upload} disabled={empty} onClick={onExport}>Export</Button>
      </header>
      <div className="flex min-h-0 flex-1 gap-5">
        <Tray c={c} onDescribe={describe} />
        <div className="relative flex min-w-0 flex-1 flex-col">
          {view.stuck && <div role="status" data-testid="compose-stuck" className="glass absolute top-0 left-1/2 z-20 flex max-w-full -translate-x-1/2 items-center gap-3 rounded-full py-1.5 pr-1.5 pl-4 text-sm">
            <CircleAlert size={15} className="shrink-0 text-warn" /><span className="min-w-0 truncate" title={view.stuck.message}>{view.stuck.limit ? 'Limit reached' : view.stuck.message}</span>
            <Button variant="primary" onClick={async () => { const editorId = await c.choice.start(); if (editorId) void c.run({ do: 'carryOn', editorId }) }} className="!rounded-full" disabled={!c.choice.ready}>Carry on</Button>
          </div>}
          <div className="min-h-0 flex-1 p-2"><Preview project={project} bare>
            {empty ? <button type="button" aria-label="Add the first scene" onClick={describe} className="group/first absolute inset-0 flex items-center justify-center"><span className="halo flex size-20 items-center justify-center rounded-full bg-accent/15 text-accent transition-transform duration-200 ease-out-strong group-hover/first:scale-108"><Plus size={30} strokeWidth={1.5} /></span></button> : <Words c={c} />}
          </Preview></div>
          <div className="flex h-[58px] shrink-0 items-center justify-center">{scene && scene.takes.length > 0 && <SceneBar key={scene.id} c={c} scene={scene} />}</div>
        </div>
        <div className="flex shrink-0 items-center pr-1"><LookStrip c={c} /></div>
      </div>
      <Strip c={c} onDescribe={describe} />
      <Describe open={describing} onClose={() => setDescribing(false)} onAdd={(ask) => void c.add({ ask }, { name: ask || 'Open scene', clip: null, length: 2.5 })} />
      {children}
    </div>
  )
}
