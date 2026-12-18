/** Kept clips in groups, one for each animation they will teach. Drag a clip onto another picture to put them together. */
import { useEffect, useRef, useState, type PointerEvent as ReactPointer, type ReactNode } from 'react'
import { ArrowLeft, Clock, Ellipsis, Film, GraduationCap, Plus, X } from 'lucide-react'
import { animationChoices, groupPieces, UNCATEGORISED, type PartView, type Piece, type PieceGroup } from '@shared/parts'
import { ActionEditor, useActionEditor } from '../editors'
import { cx } from '../lib'
import { Button, IconButton, Menu } from '../ui'
import { round } from './parts-ui'

type Drag = { id: string; x: number; y: number; dx: number; dy: number; moved: boolean; over: string | null }
const NEW = 'new'

function Cover({ part }: { part: PartView }) {
  const sample = (part.approved ?? part.draft)?.samples.find((s) => s.video)?.video, example = part.examples[0], src = sample ?? example?.clip
  return src ? <video src={`${src}#t=0.8`} poster={sample ? undefined : example?.poster ?? undefined} muted playsInline preload="metadata" aria-hidden className="size-full object-cover" />
    : <span className="flex size-full items-center justify-center text-fg-4"><Film size={18} /></span>
}

interface Props {
  /** Every piece of the video, for the names already used in it. */ pieces: Piece[]
  kept: Piece[]; parts: PartView[]; categories: string[]
  clip: (piece: Piece, playing: boolean) => ReactNode
  /** The group's name, with the way to change it. */ name: (group: PieceGroup) => ReactNode
  onMove: (ids: string[], patch: Partial<Piece>) => void; onBack: () => void; onClose: () => void
  /** Keeps them, and learns them too when an editor is given. */ onDone: (learnWith: string | null) => Promise<void>
}

export function PartSort({ pieces, kept, parts, categories, clip, name, onMove, onBack, onClose, onDone }: Props) {
  const groups = groupPieces(kept, parts), others = parts.filter((p) => !groups.some((g) => g.part?.id === p.id)), learn = useActionEditor('learn')
  const [drag, setDrag] = useState<Drag | null>(null), [hover, setHover] = useState(''), [busy, setBusy] = useState<'learn' | 'later' | null>(null), held = useRef<HTMLElement | null>(null), box = useRef<HTMLDivElement>(null)
  // Focus stays inside without landing on a button, whose hint would cover the first group.
  useEffect(() => box.current?.focus(), [])

  /** A group of its own, under a name nothing else has. */
  const alone = (p: Piece): Partial<Piece> => {
    const taken = new Set([...parts, ...groups].map((x) => x.name.toLowerCase())), base = (p.what || 'New animation').slice(0, 70)
    let next = base
    for (let n = 2; taken.has(next.toLowerCase()); n++) next = `${base} ${n}`
    return { partId: null, newPart: { name: next, category: p.newPart?.category ?? parts.find((x) => x.id === p.partId)?.category ?? UNCATEGORISED } }
  }
  const into = (key: string, piece: Piece) => {
    const group = groups.find((g) => g.key === key)
    if (!group?.pieces.includes(piece)) onMove([piece.id], key === NEW ? alone(piece) : group?.patch ?? { partId: key, newPart: null })
  }
  const under = (x: number, y: number) => document.elementsFromPoint(x, y).find((e) => !held.current?.contains(e) && e.closest('[data-group]'))?.closest<HTMLElement>('[data-group]')?.dataset.group ?? null
  const dragging = (piece: Piece) => ({
    onPointerDown: (e: ReactPointer<HTMLElement>) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); held.current = e.currentTarget; setDrag({ id: piece.id, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false, over: null }) },
    onPointerMove: (e: ReactPointer<HTMLElement>) => {
      const { clientX, clientY } = e
      setDrag((d) => { if (!d) return d; const dx = clientX - d.x, dy = clientY - d.y; return { ...d, dx, dy, moved: d.moved || Math.hypot(dx, dy) > 4, over: under(clientX, clientY) } })
    },
    onPointerUp: () => { if (drag?.moved && drag.over) into(drag.over, piece); setDrag(null) },
    onPointerCancel: () => setDrag(null)
  })
  const lit = (key: string) => !!drag?.moved && drag.over === key
  const done = async (how: 'learn' | 'later') => {
    const editorId = how === 'learn' ? await learn.start() : null
    if (how === 'learn' && !editorId) return
    setBusy(how); await onDone(editorId); setBusy(null)
  }

  return (
    <div ref={box} tabIndex={-1} data-testid="part-sort" className="outline-none flex h-full min-h-0 flex-col rounded-[inherit]">
      <header className="flex h-14 shrink-0 items-center gap-3 px-4">
        <IconButton label="Back" icon={ArrowLeft} onClick={onBack} /><span className="flex-1" /><IconButton label="Close" icon={X} onClick={onClose} />
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">
        <ul aria-label="Groups" className="flex flex-wrap items-stretch gap-4">
          {groups.map((g) => (
            <li key={g.key} data-group={g.key} data-testid="group" className={cx('flex min-w-0 flex-col rounded-2xl border p-3 transition-[border-color,background-color] duration-150', lit(g.key) ? 'border-accent bg-accent-soft' : 'border-line bg-field')}>
              <div data-own className="mb-2.5 flex min-w-0 px-1">{name(g)}</div>
              <ul aria-label={g.name} className="flex flex-1 flex-wrap items-start gap-3">
                {g.part && <li aria-hidden className="aspect-video w-[264px] overflow-hidden rounded-xl bg-stage opacity-35"><Cover part={parts.find((p) => p.id === g.part!.id)!} /></li>}
                {g.pieces.map((p) => {
                  const grabbed = drag?.id === p.id && drag.moved
                  return (
                    <li key={p.id} data-piece={p.what} className={cx('appear group/piece relative aspect-video w-[264px]', grabbed && 'z-30')} onPointerEnter={() => setHover(p.id)} onPointerLeave={() => setHover('')}>
                      <span {...dragging(p)} role="img" aria-label={p.what} className="absolute inset-0 cursor-grab touch-none overflow-hidden rounded-xl bg-stage active:cursor-grabbing"
                        style={{ transform: grabbed ? `translate(${drag.dx}px, ${drag.dy}px) scale(1.05)` : undefined, transition: grabbed ? 'none' : 'transform 220ms var(--ease-out-strong)', boxShadow: grabbed ? '0 24px 60px -16px oklch(0 0 0 / 70%)' : undefined }}>
                        {clip(p, hover === p.id && !drag)}
                      </span>
                      {!drag && (
                        <span className="absolute top-2 right-2 opacity-0 transition-opacity duration-150 group-hover/piece:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100">
                          <Menu trigger={<button type="button" aria-label={`Move ${p.what}`} className={cx(round, 'size-7 bg-[oklch(0_0_0/65%)] text-[oklch(0.95_0_0)]')}><Ellipsis size={14} /></button>} items={[
                            ...(g.pieces.length > 1 || g.part ? [{ label: 'On its own', icon: Plus, onSelect: () => into(NEW, p) }, 'separator' as const] : []),
                            ...animationChoices(p, pieces, parts, categories).flatMap((x) => x.choices).filter((c) => !c.chosen).map((c) => ({ label: c.name, onSelect: () => onMove([p.id], c.patch) }))
                          ]} />
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}
          <li data-group={NEW} aria-hidden className={cx('flex min-h-[206px] w-[290px] items-center justify-center rounded-2xl border border-dashed transition-colors duration-150', lit(NEW) ? 'border-accent bg-accent-soft text-accent' : 'border-line text-fg-4')}><Plus size={22} strokeWidth={1.5} /></li>
        </ul>
      </div>
      {others.length > 0 && (
        <ul aria-label="Your animations" className="no-scrollbar flex shrink-0 gap-3 overflow-x-auto border-t border-line px-6 py-4">
          {others.map((p) => (
            <li key={p.id} data-group={p.id} className="w-[132px] shrink-0">
              <span className={cx('block aspect-video overflow-hidden rounded-xl bg-stage transition-shadow duration-150', lit(p.id) && 'shadow-[0_0_0_2px_var(--accent)]')}><Cover part={p} /></span>
              <span data-own className="mt-1.5 block truncate text-xs text-fg-3">{p.name}</span>
            </li>
          ))}
        </ul>
      )}
      <footer className="flex h-16 shrink-0 items-center gap-3 border-t border-line px-6">
        <span title="About 20 minutes for each clip" className="tnum flex items-center gap-1.5 text-xs text-fg-3"><Clock size={13} />~{kept.length * 20} min</span>
        <span className="flex-1" />
        <ActionEditor choice={learn} />
        <Button variant="ghost" size="lg" busy={busy === 'later'} disabled={!!busy} onClick={() => void done('later')}>Later</Button>
        <Button variant="primary" size="lg" icon={GraduationCap} busy={busy === 'learn'} disabled={!!busy || !learn.ready} onClick={() => void done('learn')}>Learn</Button>
      </footer>
    </div>
  )
}
