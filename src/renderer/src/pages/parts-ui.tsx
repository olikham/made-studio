/** Pieces the Parts screens share: looping clips, a name box and an are-you-sure box. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { GraduationCap, Play } from 'lucide-react'
import { UNCATEGORISED, type PartView } from '@shared/parts'
import { api, attempt, cx } from '../lib'
import { useActionEditor } from '../editors'
import { Button, Dialog, Field, Input, Select } from '../ui'

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** 4.2s, or 1:04.2 from a minute on. */
export const at = (s: number) => { const t = Math.round(s * 10) / 10; return t < 60 ? `${t.toFixed(1)}s` : `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` }
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const IN_PROGRESS = new Set(['waiting', 'measuring', 'rebuilding'])

/** A part is learnt only once this is pressed, by the editor chosen for learning. */
export function LearnButton({ part, size, className }: { part: PartView; size?: 'sm'; className?: string }) {
  const [busy, setBusy] = useState(false), choice = useActionEditor('learn'), label = part.approved || part.draft ? 'Learn again' : 'Learn'
  const learn = async () => { const editorId = await choice.start(); if (!editorId) return; setBusy(true); await attempt(() => api('parts.learn', { id: part.id, on: true, editorId }), 'Not started'); setBusy(false) }
  // On a tile the name says which one it is for.
  return <><Button variant={size ? 'secondary' : 'primary'} size={size} icon={GraduationCap} busy={busy} disabled={!choice.ready} className={className} aria-label={size ? `${label} ${part.name}` : undefined} onClick={() => void learn()}>{label}</Button>{choice.dialog}</>
}

/** One or two clips that play together, on a loop. Press to play or pause; `auto` starts them, `hover` plays while pointed at. */
export function Clips({ clips, label, mode, className }: { clips: { src: string; poster?: string | null; caption?: string }[]; label: string; mode: 'auto' | 'hover'; className?: string }) {
  const box = useRef<HTMLDivElement>(null), [playing, setPlaying] = useState(false), held = useRef(false)
  const videos = () => [...(box.current?.querySelectorAll('video') ?? [])]
  const play = () => { const list = videos(), t = list[0]?.currentTime ?? 0; setPlaying(true); for (const v of list) { if (Math.abs(v.currentTime - t) > 0.05) v.currentTime = t; void v.play().catch(() => null) } }
  const pause = () => { setPlaying(false); for (const v of videos()) v.pause() }
  // Clips a frame or two apart in length would drift, so the first one starts them all again.
  const again = () => { for (const v of videos()) { v.currentTime = 0; void v.play().catch(() => null) } }
  const source = clips.map((c) => c.src).join()
  useEffect(() => { held.current = false; if (mode === 'auto' && !calm()) play(); else pause() }, [source, mode])
  return (
    <div ref={box} className={cx('group/clips relative flex gap-2', className)}
      onMouseEnter={() => { if (mode === 'hover' && !calm()) play() }} onMouseLeave={() => { if (mode === 'hover' && !held.current) pause() }}>
      {clips.map((c, i) => (
        <figure key={c.src} className="relative min-w-0 flex-1 overflow-hidden rounded-lg bg-stage">
          <video src={c.src} poster={c.poster ?? undefined} muted playsInline preload="metadata" onEnded={i === 0 ? again : undefined} className="aspect-video w-full object-contain" />
          {c.caption && <figcaption className="absolute top-2 left-2 rounded-sm bg-[oklch(0_0_0/65%)] px-1.5 text-2xs text-[oklch(1_0_0)]">{c.caption}</figcaption>}
        </figure>
      ))}
      <button type="button" aria-label={`${playing ? 'Pause' : 'Play'} ${label}`} onClick={() => { if (playing) { held.current = false; pause() } else { held.current = true; play() } }}
        className="absolute inset-0 flex items-center justify-center rounded-lg">
        <span className={cx('flex size-9 items-center justify-center rounded-full bg-[oklch(0_0_0/60%)] text-[oklch(1_0_0)] transition-opacity duration-150', playing && 'opacity-0')}><Play size={15} fill="currentColor" /></span>
      </button>
    </div>
  )
}

export function Confirm({ open, title, children, action, onClose, onYes }: { open: boolean; title: string; children: ReactNode; action: string; onClose: () => void; onYes: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onClose={onClose} title={title} width={420} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="danger" busy={busy} onClick={async () => { setBusy(true); await onYes(); setBusy(false); onClose() }}>{action}</Button>
    </>}><p className="text-fg-2">{children}</p></Dialog>
  )
}

/** Asks for a name, and a category when there is a choice of them. */
export function NameDialog({ open, title, start, categories, action, onClose, onSave }: {
  open: boolean; title: string; start: { name: string; category?: string }; categories?: string[]; action: string
  onClose: () => void; /** False keeps the box open, after the reason has been shown. */ onSave: (name: string, category: string) => Promise<boolean>
}) {
  const [name, setName] = useState(''), [category, setCategory] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setName(start.name); setCategory(start.category ?? UNCATEGORISED) } }, [open])
  const save = async () => { if (!name.trim() || busy) return; setBusy(true); const done = await onSave(name.trim(), category); setBusy(false); if (done) onClose() }
  return (
    <Dialog open={open} onClose={onClose} title={title} width={400} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" busy={busy} disabled={!name.trim()} onClick={() => void save()}>{action}</Button>
    </>}>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="Name"><Input autoFocus maxLength={categories ? 80 : 60} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} /></Field>
        {categories && <Field label="Category"><Select label="Category" value={category} onChange={setCategory} options={[...categories, UNCATEGORISED].map((c) => ({ value: c, label: c }))} /></Field>}
      </form>
    </Dialog>
  )
}
