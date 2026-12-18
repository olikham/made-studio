/** With no videos yet, Home leads with a first one: the animations you have, playing. One press puts them in a video. */
import { useEffect, useRef, useState } from 'react'
import { Play } from 'lucide-react'
import type { PartView } from '@shared/parts'
import { FORMATS } from '@shared/types'
import { api, attempt, cx, useApp } from '../lib'
import { calm } from './parts-ui'

const MOST = 4
const film = (p: PartView) => p.approved?.samples.find((s) => s.video)?.video ?? null

/** Approved animations for a first video: one of each kind before a second of any, in the library's own order. */
export function firstScenes(parts: PartView[], categories: string[]): PartView[] {
  const ready = parts.filter(film), rank = (p: PartView) => { const at = categories.indexOf(p.category); return at < 0 ? categories.length : at }
  const turn = (p: PartView) => ready.filter((x) => x.category === p.category).indexOf(p)
  return [...ready].sort((a, b) => turn(a) - turn(b) || rank(a) - rank(b)).slice(0, MOST).sort((a, b) => rank(a) - rank(b))
}

export function FirstVideo() {
  const settings = useApp((s) => s.settings)
  const [scenes, setScenes] = useState<PartView[]>([]), [at, setAt] = useState(0), [busy, setBusy] = useState(false)
  const films = useRef<(HTMLVideoElement | null)[]>([])
  useEffect(() => {
    // Asked of the disk: while the app opens, its own list is empty for a moment for everyone.
    void Promise.all([api('projects.list'), api('parts.list')]).then(([projects, library]) => { if (!projects.length) setScenes(firstScenes(library.parts, library.categories)) }, () => null)
  }, [])
  useEffect(() => {
    films.current.forEach((v, i) => { if (!v) return; if (i === at && !calm()) { v.currentTime = 0; void v.play().catch(() => null) } else v.pause() })
  }, [at, scenes])
  if (!scenes.length || !settings) return null

  const make = async () => {
    setBusy(true)
    const { width, height } = FORMATS.youtube
    const made = await attempt(async () => {
      const project = await api('projects.create', { name: 'My first video', client: '', clientId: '', type: '', description: '', brief: '', direction: '', brand: '', platform: 'youtube', width, height, fps: settings.defaultFps, duration: settings.defaultDuration, deadline: '', price: 0, styleId: '', compose: true })
      for (const part of scenes) await api('compose.do', { projectId: project.id, op: { do: 'add', partId: part.id } })
      return project
    }, 'Could not make the video')
    await useApp.getState().loadProjects()
    setBusy(false)
    if (made) useApp.getState().go('workspace', made.id)
  }
  return (
    <button type="button" data-first aria-label="Make your first video" disabled={busy} onClick={() => void make()} className="rise-in group/first min-w-0 rounded-xl text-left outline-offset-4" style={{ flex: `${16 / 9} 1 calc(var(--cover) * ${16 / 9})`, maxWidth: 'calc(var(--cover) * 2.3)' }}>
      <span className="halo block rounded-xl transition-transform duration-300 ease-out-strong group-hover/first:-translate-y-1 group-active/first:scale-[0.985]">
        <span className="relative block aspect-video overflow-hidden rounded-xl bg-stage">
          {scenes.map((p, i) => <video key={p.id} ref={(v) => { films.current[i] = v }} src={film(p)!} muted playsInline preload="auto" aria-hidden onEnded={() => setAt((i + 1) % scenes.length)}
            loop={scenes.length === 1} className={cx('absolute inset-0 size-full object-cover transition-opacity duration-500', i === at ? 'opacity-100' : 'opacity-0')} />)}
          {/* In the corner, so what the animation says is never behind it. */}
          <span aria-hidden className="absolute inset-x-0 bottom-0 flex items-center gap-4 bg-[linear-gradient(transparent,oklch(0_0_0/55%))] p-5 pt-16">
            <span className={cx('flex size-14 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent shadow-[inset_0_1px_0_oklch(1_0_0/35%),0_0_50px_-6px_var(--accent)] transition-transform duration-300 ease-out-strong group-hover/first:scale-110', busy && 'animate-pulse')}><Play size={22} fill="currentColor" className="translate-x-0.5" /></span>
            {scenes.map((p, i) => <span key={p.id} className={cx('h-1 flex-1 rounded-full transition-colors duration-300 [&+&]:-ml-2', i === at ? 'bg-accent' : 'bg-white/35')} />)}
          </span>
        </span>
      </span>
      <span className="mt-2.5 block text-[13px] font-medium text-fg-2 group-hover/first:text-fg">Your first video</span>
    </button>
  )
}
