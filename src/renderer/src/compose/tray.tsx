/** The animations, playing under the pointer. Clicking one makes it the next scene. */
import { useRef, useState, type CSSProperties } from 'react'
import { Check, Film, Plus, Sparkle } from 'lucide-react'
import type { PartView } from '@shared/parts'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Dialog } from '../ui'
import { calm, Clips } from '../pages/parts-ui'
import { useParts } from '../pages/parts'
import type { Compose } from './use-compose'

const tile = 'lit-hover block w-full overflow-hidden rounded-xl border border-[var(--glass-edge)] bg-stage text-left outline-offset-2'
const reveal = 'transition-[opacity,transform] duration-200 ease-out-strong'

function PartTile({ part, index, onUse, onLook }: { part: PartView; index: number; onUse: () => void; onLook: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const sample = (part.approved ?? part.draft)?.samples.find((s) => s.video)?.video, example = part.examples[0], src = sample ?? example?.clip
  const play = () => { if (!calm()) void video.current?.play().catch(() => null) }
  const stop = () => { const v = video.current; if (v) { v.pause(); v.currentTime = Math.min(0.8, v.duration || 0.8) } }
  const ready = !!part.approved
  return (
    <li className="rise-in" style={{ '--i': Math.min(index, 10) } as CSSProperties} onMouseEnter={play} onMouseLeave={stop}>
      <button type="button" aria-label={`${ready ? 'Add' : part.draft ? 'Approve' : 'Teach'} ${part.name}`} data-state={ready ? 'ready' : part.draft ? 'draft' : 'untaught'}
        onClick={ready ? onUse : onLook} onFocus={(e) => e.currentTarget.matches(':focus-visible') && play()} onBlur={stop}
        className={cx(tile, 'group/part relative', !ready && 'opacity-50 hover:opacity-100 focus-visible:opacity-100')}>
        <span className="block aspect-video w-full">
          {src ? <video ref={video} src={`${src}#t=0.8`} poster={sample ? undefined : example?.poster ?? undefined} muted loop playsInline preload="metadata" aria-hidden className="size-full object-cover" />
            : <span className="flex size-full items-center justify-center text-fg-4"><Film size={18} /></span>}
        </span>
        {part.draft && !ready && <span aria-hidden className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-accent text-on-accent"><Check size={12} strokeWidth={2.5} /></span>}
        {ready && <span aria-hidden className={cx('absolute right-2 bottom-2 flex size-6 scale-75 items-center justify-center rounded-full bg-accent text-on-accent opacity-0', reveal,
          'group-hover/part:scale-100 group-hover/part:opacity-100 group-focus-visible/part:scale-100 group-focus-visible/part:opacity-100')}><Plus size={14} strokeWidth={2.25} /></span>}
      </button>
      <span aria-hidden data-own className="mt-1.5 block truncate px-0.5 text-xs text-fg-3">{part.name}</span>
    </li>
  )
}

/** New samples, looked at and approved without leaving the video. */
function Approve({ part, onClose, onDone }: { part: PartView; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const approve = async () => { setBusy(true); const ok = await attempt(() => api('parts.approve', { id: part.id }), 'Not approved'); setBusy(false); if (ok) onDone() }
  return (
    <Dialog open onClose={onClose} title={part.name} width={860} footer={<Button variant="primary" icon={Check} busy={busy} onClick={() => void approve()}>Approve</Button>}>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] gap-3">{part.draft!.samples.filter((s) => s.video).map((s) => <Clips key={s.video} clips={[{ src: s.video! }]} label={s.name || part.name} mode="auto" />)}</div>
    </Dialog>
  )
}

const rank = (p: PartView) => p.approved ? 0 : p.draft ? 1 : 2
/** Untaught ones are taught in Animations. */
const teach = (id: string) => { localStorage.setItem('library-tab', 'parts'); sessionStorage.setItem('open-part', id); useApp.getState().go('templates') }

export function Tray({ c, onDescribe }: { c: Compose; onDescribe: () => void }) {
  const { library, load } = useParts(), [approving, setApproving] = useState<string | null>(null), [about, setAbout] = useState(c.project.brief)
  const parts = [...(library?.parts ?? [])].sort((a, b) => rank(a) - rank(b)), draft = parts.find((p) => p.id === approving && p.draft)
  const save = async () => {
    if (about === c.project.brief) return
    await attempt(() => api('projects.update', { id: c.project.id, patch: { brief: about } }), 'Not saved')
    await useApp.getState().loadProjects()
  }
  return (
    <aside aria-label="Animations" className="glass flex w-[300px] shrink-0 flex-col overflow-hidden rounded-2xl">
      <textarea aria-label="What’s it about?" placeholder="What’s it about?" value={about} maxLength={4000} rows={1} onChange={(e) => setAbout(e.target.value)} onBlur={() => void save()}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur() } }}
        className="field-sizing-content mx-3 mt-3 max-h-32 shrink-0 resize-none rounded-xl bg-field px-3.5 py-2.5 text-sm outline-none transition-shadow duration-150 placeholder:text-fg-3 focus:shadow-[0_0_0_1.5px_var(--accent)]" />
      <ul data-testid="tray" className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-x-3 gap-y-3.5 overflow-y-auto p-3 pt-3.5">
        <li className="rise-in">
          <button type="button" aria-label="Describe a scene" onClick={onDescribe} className={cx(tile, '!bg-transparent')}>
            <span className="flex aspect-video w-full items-center justify-center bg-[radial-gradient(circle_at_50%_120%,color-mix(in_oklab,var(--accent)_55%,transparent),transparent_70%)] text-accent"><Sparkle size={22} strokeWidth={1.5} /></span>
          </button>
          <span aria-hidden className="mt-1.5 block px-0.5 text-xs text-fg-3">Describe</span>
        </li>
        {parts.map((p, i) => <PartTile key={p.id} part={p} index={i + 1} onUse={() => void c.add({ partId: p.id }, { name: p.name, clip: p.approved?.samples.find((s) => s.video)?.video ?? null, length: 3 })} onLook={() => p.draft ? setApproving(p.id) : teach(p.id)} />)}
      </ul>
      {draft && <Approve part={draft} onClose={() => setApproving(null)} onDone={() => { setApproving(null); void load() }} />}
    </aside>
  )
}
