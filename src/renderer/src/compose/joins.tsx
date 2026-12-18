/** How one scene turns into the next: a small button between the two, with each way playing as a picture. */
import { type CSSProperties } from 'react'
import { Popover } from '@base-ui/react/popover'
import { ArrowRight, Blend, CircleDot, Maximize2, PanelRight, Scissors } from 'lucide-react'
import { JOINS, type Join, type Look, type SceneView } from '@shared/compose'
import { cx } from '../lib'
import { Button } from '../ui'
import type { Compose } from './use-compose'

const WAYS: Record<Join, { name: string; icon: typeof ArrowRight }> = {
  cut: { name: 'Cut', icon: Scissors }, slide: { name: 'Slide', icon: ArrowRight }, zoom: { name: 'Zoom', icon: Maximize2 },
  fade: { name: 'Fade', icon: Blend }, sweep: { name: 'Sweep', icon: PanelRight }, circle: { name: 'Circle', icon: CircleDot }
}

/** Two blank scenes in the video's own colours, joined this way again and again. */
function Art({ join, look, tall }: { join: Join; look: Look; tall: boolean }) {
  return (
    <span aria-hidden data-join-art={join} data-tall={tall || undefined} className="relative block aspect-video w-full overflow-hidden rounded-lg" style={{ background: look.background, '--a': look.surface, '--b': look.accent } as CSSProperties}>
      <i className="join-from" /><i className="join-to" />{join === 'sweep' && <i className="join-panel" style={{ background: look.text }} />}
    </span>
  )
}

export function JoinButton({ c, scene, left }: { c: Compose; /** The scene that arrives. */ scene: SceneView; left: number }) {
  const now = scene.join, { icon: Icon, name } = WAYS[now], tall = c.project.height > c.project.width, alike = c.view.scenes.slice(1).every((s) => s.join === now)
  return (
    <div className="absolute -bottom-3 z-20" style={{ transform: `translateX(${left - 12}px)` }}>
      <Popover.Root>
        <Popover.Trigger aria-label={`Join into ${scene.name}: ${name}`} title={name} data-testid="join"
          className={cx('flex size-6 items-center justify-center rounded-full bg-panel shadow-[0_0_0_1px_var(--line-strong),0_4px_14px_-4px_oklch(0_0_0/60%)] transition-[transform,color] duration-150 ease-out-strong hover:scale-115 hover:text-accent data-[popup-open]:text-accent', now === 'cut' ? 'text-fg-3' : 'text-fg-2')}>
          <Icon size={12} strokeWidth={2} />
        </Popover.Trigger>
        <Popover.Portal><Popover.Positioner side="top" sideOffset={14} collisionPadding={12} className="z-50">
          <Popover.Popup className="pop w-96 rounded-2xl bg-panel p-3 shadow-(--shadow) outline-none" data-testid="joins">
            <Popover.Title className="sr-only">How the scenes join</Popover.Title>
            <div role="radiogroup" aria-label="Join" className="grid grid-cols-3 gap-2.5">
              {JOINS.map((join) => (
                <button key={join} type="button" role="radio" aria-checked={join === now} onClick={() => void c.join(scene.id, join)} className="group/join flex flex-col gap-1.5 text-center text-xs text-fg-2 outline-offset-4">
                  <span className={cx('block rounded-lg transition-shadow duration-150', join === now ? 'shadow-[0_0_0_2px_var(--accent)]' : 'shadow-[0_0_0_1px_var(--line)] group-hover/join:shadow-[0_0_0_1.5px_var(--line-strong)]')}><Art join={join} look={c.view.look} tall={tall} /></span>
                  <span className={cx(join === now && 'text-fg')}>{WAYS[join].name}</span>
                </button>
              ))}
            </div>
            {c.view.scenes.length > 2 && <div className="mt-3 flex justify-center"><Button variant="ghost" disabled={alike} onClick={() => void c.join(null, now, scene.id)} className="!rounded-full">Use everywhere</Button></div>}
          </Popover.Popup>
        </Popover.Positioner></Popover.Portal>
      </Popover.Root>
    </div>
  )
}
