/** Home's wall of videos: each one a picture in its own shape, with nothing to read but its name. */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Clock, Ellipsis, Plus } from 'lucide-react'
import type { Project, RenderJob } from '@shared/types'
import { api, cx, daysUntil, deadlineText, useApp } from '../lib'
import { ContextMenu, Cover, Menu, type MenuEntry } from '../ui'
import { useAssets } from './assets'

/** Rows fill the width while every cover in a row keeps its shape: room is shared out by how wide each one is. */
const shape = (ratio: number): CSSProperties => ({ flex: `${ratio} 1 calc(var(--cover) * ${ratio})` })
const ratioOf = (p: Project) => Math.min(2.4, Math.max(0.5, p.width / p.height))
export const PLAYS = /\.(mp4|m4v|webm)$/i
export const media = (path: string) => `msmedia://file/?p=${encodeURIComponent(path)}`

/** True once the element has been near the screen, so a long list of videos loads a few at a time. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (seen || !ref.current) return
    const watch = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setSeen(true) }, { rootMargin: '300px' })
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [seen])
  return [ref, seen] as const
}

/** The video's still: the kept one at once, then a fresh one if the video has changed since. Undefined while looking. */
function usePoster(project: Project, wanted: boolean): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!wanted) return
    let live = true
    const set = (next: string | null) => { if (live) setUrl(next) }
    void api('projects.poster', { id: project.id }).then(async (kept) => {
      if (kept) set(kept)
      const fresh = await api('projects.poster', { id: project.id, make: true })
      set(fresh)
    }).catch(() => set(null))
    return () => { live = false }
  }, [project.id, project.updatedAt, wanted])
  return url
}

const image = 'absolute inset-0 size-full object-cover'

/** A new video has no frame of its own yet, so its first footage stands in. */
function FootageStill({ id }: { id: string }) {
  const { assets } = useAssets(id)
  const still = assets?.find((a) => a.thumbUrl && !a.missing)?.thumbUrl
  return still ? <img src={still} alt="" crossOrigin="anonymous" className={cx(image, 'appear')} /> : null
}

/** The light a picture throws: its strongest colour, and where it stands on the page. */
export interface Light { colour: string; x: number; y: number }

/** The picture's strongest colour, with greys, blacks and whites counting for little. Null when it has none. */
function colourOf(box: Element | null): string | null {
  const from = box?.querySelector<HTMLImageElement | HTMLVideoElement>('video, img')
  if (!from) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 24
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(from, 0, 0, 24, 24)
    const { data } = ctx.getImageData(0, 0, 24, 24)
    let r = 0, g = 0, b = 0, total = 0
    for (let i = 0; i < data.length; i += 4) {
      const weight = (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])) ** 2
      r += data[i] * weight; g += data[i + 1] * weight; b += data[i + 2] * weight; total += weight
    }
    return total > 24 * 24 * 60 ? `rgb(${Math.round(r / total)} ${Math.round(g / total)} ${Math.round(b / total)})` : null
  } catch { return null }
}

export function VideoCover({ project, render, progress, working, index, menu, onLight }: {
  project: Project; /** The newest finished file. */ render?: RenderJob; /** How far its file is, while one is being made. */ progress: number | null
  working: boolean; index: number; menu: MenuEntry[]; onLight: (light: Light | null) => void
}) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const film = useRef<HTMLVideoElement>(null)
  const [broken, setBroken] = useState(false)
  const url = render?.url && PLAYS.test(render.output) && !broken ? render.url : null
  const poster = usePoster(project, seen && !url)
  const rest = Math.max(0.1, project.duration * 0.4)
  const days = ['delivered', 'archived'].includes(project.status) ? null : daysUntil(project.deadline)
  const due = days !== null && days <= 7 ? deadlineText(project.deadline) : null

  const enter = () => {
    const box = ref.current, page = box?.closest('[data-sky]')?.getBoundingClientRect()
    if (box && page) {
      const r = box.getBoundingClientRect()
      onLight({ colour: colourOf(box) ?? 'var(--accent)', x: r.left + r.width / 2 - page.left, y: r.top + r.height / 2 - page.top })
    }
    const v = film.current
    if (v && !matchMedia('(prefers-reduced-motion: reduce)').matches) { v.currentTime = 0; void v.play().catch(() => null) }
  }
  const leave = () => { onLight(null); const v = film.current; if (v && !v.paused) { v.pause(); v.currentTime = rest } }

  return (
    <div className="rise-in min-w-0" data-cover={project.name} style={{ ...shape(ratioOf(project)), '--i': Math.min(index, 12) } as CSSProperties}>
      <ContextMenu items={menu}>
        <div ref={ref} onPointerEnter={enter} onPointerLeave={leave} className="group/cover relative">
          <button type="button" onClick={() => useApp.getState().go('workspace', project.id)} aria-label={`Open ${project.name}`} className="block w-full rounded-xl text-left outline-offset-4">
            <span className={cx('lit-hover block overflow-hidden rounded-xl bg-stage', working && 'halo overflow-visible')} style={{ aspectRatio: ratioOf(project) }}>
              <span className="absolute inset-0 overflow-hidden rounded-[inherit]">
                <Cover name={project.name} className="absolute inset-0 size-full"><span className="font-display text-[clamp(40px,6vw,88px)] leading-none text-white/75">{project.name.slice(0, 1)}</span></Cover>
                {url ? seen && <video ref={film} src={`${url}#t=${rest.toFixed(2)}`} poster={render?.cover ? media(render.cover) : undefined} muted loop playsInline preload="metadata" crossOrigin="anonymous" aria-hidden onError={() => setBroken(true)} className={image} />
                  : poster ? <img src={poster} alt="" crossOrigin="anonymous" className={cx(image, 'appear transition-transform duration-700 ease-out-strong group-hover/cover:scale-[1.04]')} />
                  : poster === null && <FootageStill id={project.id} />}
              </span>
              {due && <span title={due.text} aria-label={due.text} className={cx('tnum absolute top-2.5 left-2.5 z-10 flex h-6 items-center gap-1 rounded-full bg-[oklch(0_0_0/62%)] px-2 text-2xs font-medium backdrop-blur-md', days! < 0 ? 'text-[oklch(0.78_0.14_25)]' : 'text-[oklch(0.95_0_0)]')}><Clock size={11} />{days}d</span>}
              {progress !== null && <span role="progressbar" aria-label={`Rendering ${project.name}`} aria-valuenow={Math.round(progress)} className="absolute inset-x-3 bottom-3 z-10 h-1 overflow-hidden rounded-full bg-[oklch(0_0_0/55%)]">
                <span className="block h-full origin-left rounded-full bg-accent shadow-[0_0_10px_var(--accent)] transition-transform duration-300 ease-out-strong" style={{ transform: `scaleX(${Math.max(0.02, progress / 100)})` }} /></span>}
            </span>
            <span data-own className="mt-2.5 block truncate text-[13px] font-medium text-fg-2 transition-colors duration-150 group-hover/cover:text-fg">{project.name}</span>
          </button>
          <span className="absolute top-2 right-2 z-10 opacity-0 transition-opacity duration-150 group-hover/cover:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100">
            <Menu items={menu} trigger={<button type="button" aria-label={`Actions for ${project.name}`} className="inline-flex size-7 items-center justify-center rounded-full bg-[oklch(0_0_0/62%)] text-[oklch(0.95_0_0)] backdrop-blur-md hover:bg-[oklch(0_0_0/80%)]"><Ellipsis size={15} /></button>} />
          </span>
        </div>
      </ContextMenu>
    </div>
  )
}

/** The way in to a new video: an amber tile with light running round it. */
export function NewTile() {
  return (
    <button type="button" aria-label="New" onClick={() => useApp.setState({ newProject: true })} className="rise-in group/new min-w-0 rounded-xl text-left outline-offset-4" style={shape(0.5625)}>
      <span className="halo block rounded-xl transition-transform duration-300 ease-out-strong group-hover/new:-translate-y-1 group-active/new:scale-[0.98]">
        <span className="relative flex w-full items-center justify-center overflow-hidden rounded-xl bg-accent text-on-accent shadow-[inset_0_1px_0_oklch(1_0_0/35%),0_24px_60px_-24px_var(--accent)]" style={{ aspectRatio: 0.5625 }}>
          <span aria-hidden className="absolute inset-0 bg-[radial-gradient(80%_60%_at_30%_10%,oklch(1_0_0/40%),transparent_70%)]" />
          <span aria-hidden className="absolute inset-y-0 -left-full w-full -skew-x-12 bg-[linear-gradient(90deg,transparent,oklch(1_0_0/40%),transparent)] transition-transform duration-1000 ease-out-strong group-hover/new:translate-x-[220%]" />
          <Plus size={40} strokeWidth={2} className="relative transition-transform duration-700 ease-out-strong group-hover/new:rotate-180 group-hover/new:scale-110" />
        </span>
      </span>
      <span className="mt-2.5 block text-[13px] font-medium text-fg-2 group-hover/new:text-fg">New</span>
    </button>
  )
}
