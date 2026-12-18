import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { foresee, NEW_SCENE, placed, type ComposeOp, type ComposeView, type Join, type Order, type Scene, type SceneView } from '@shared/compose'
import type { Project } from '@shared/types'
import { useActionEditor, type ActionChoice } from '../editors'
import { api, attempt } from '../lib'
import { peek, player, seek, useWork } from '../workspace/store'

/** How a scene is shown before it is there. */
export interface Added { name: string; clip: string | null; length: number }
export interface Compose {
  project: Project; view: ComposeView; selected: string | null; scene: SceneView | null; choice: ActionChoice
  places: { scene: Scene; start: number; length: number }[]
  select: (id: string | null) => void
  /** One change. False when it was refused; the reason is shown. */ run: (op: ComposeOp, added?: Added) => Promise<boolean>
  add: (what: { partId?: string; ask?: string }, shown: Added) => Promise<void>; make: (id: string, kind: Order['kind'], note?: string) => Promise<void>; remove: (id: string) => Promise<void>
  /** How a scene arrives, or every scene; then that moment plays. */ join: (id: string | null, join: Join, show?: string) => Promise<void>
}

/** Changes that have not reached the disk yet. Until they have, what the disk says is out of date. */
let pending = 0

/** Where in a scene its picture is most complete: the same moment as its still. */
const BEST = 0.72

/** The scenes of a composed video; null when it is not one, undefined until that is known. */
export function useComposition(projectId: string): [ComposeView | null | undefined, (v: ComposeView) => void] {
  const [view, setView] = useState<ComposeView | null | undefined>(undefined)
  const load = useCallback(() => void api('compose.get', { projectId }).then((v) => { if (!pending) setView(v) }, (error: Error) => {
    setView((v) => v ?? null)
    toast.error('The scenes could not be read', { id: 'compose-read', description: error.message })
  }), [projectId])
  useEffect(() => {
    load()
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = window.studio.onEvent((e) => {
      if ((e.type === 'compose-changed' || e.type === 'project-changed') && e.projectId === projectId) { clearTimeout(timer); timer = setTimeout(load, 60) }
    })
    return () => { off(); clearTimeout(timer) }
  }, [load])
  return [view, setView]
}

export function useCompose(project: Project, view: ComposeView, setView: (v: ComposeView) => void): Compose {
  const [selected, setSelected] = useState<string | null>(null), choice = useActionEditor('scene')
  const places = placed(view.scenes, project.fps), latest = useRef({ places, view, selected })
  latest.current = { places, view, selected }
  /** The newest scene added: its place while it has no id of its own, then its id. */
  const newest = useRef({ at: 0, id: '' })
  const select = (id: string | null) => {
    setSelected(id)
    const p = latest.current.places.find((x) => x.scene.id === id)
    if (!p) return
    seek(p.start + p.length * BEST)
    peek.current = { at: useWork.getState().time, from: p.start }
  }
  // Animations start from nothing, so a video just opened rests on its first scene at its best, and still plays from the start.
  const ready = useWork((s) => s.ready), first = places[0]
  useEffect(() => {
    if (!first || selected || useWork.getState().time > 0 || useWork.getState().playing) return
    const at = first.start + first.length * BEST
    if (ready) seek(at)
    useWork.setState({ time: at })
    peek.current = { at, from: first.start }
  }, [ready, !first])
  const run = async (op: ComposeOp, shown?: Added): Promise<boolean> => {
    if ('sceneId' in op && op.sceneId === NEW_SCENE) return false
    const was = latest.current.view, now = foresee(was, op, project.fps, shown)
    latest.current = { view: now, places: placed(now.scenes, project.fps), selected: op.do === 'add' ? NEW_SCENE : latest.current.selected }
    setView(now)
    if (op.do === 'add') { setSelected(NEW_SCENE); newest.current.at = Math.min(op.index ?? Infinity, now.scenes.length - 1) }
    pending++
    const next = await attempt(() => api('compose.do', { projectId: project.id, op }), 'Not changed')
    pending--
    if (!next) {
      const real = await attempt(() => api('compose.get', { projectId: project.id }))
      if (real && !pending) setView(real)
      if (latest.current.selected === NEW_SCENE) setSelected(null)
      return false
    }
    if (op.do === 'add') newest.current.id = next.scenes[Math.min(op.index ?? Infinity, next.scenes.length - 1)]?.id ?? ''
    // With more changes on their way, the last answer is the one that counts.
    if (pending) return true
    setView(next)
    const on = latest.current.selected === NEW_SCENE ? newest.current.id : op.do === 'restore' ? op.scene.id : latest.current.selected
    if (on !== latest.current.selected) setSelected(on)
    // The player reloads and returns to this time, so it is worked out for the video as it is now.
    const p = on && !['look', 'logo', 'make', 'stop', 'carryOn', 'join'].includes(op.do) ? placed(next.scenes, project.fps).find((x) => x.scene.id === on) : null
    if (p) {
      const at = p.start + p.length * BEST
      if (useWork.getState().ready) seek(at)
      useWork.setState({ time: at, playing: false })
      peek.current = { at, from: p.start }
    }
    return true
  }
  const showing = useRef(0)
  useEffect(() => () => { showing.current++ }, [])
  /** Plays the moment a scene arrives, once the changed video has loaded. */
  const showJoin = async (id: string) => {
    const turn = ++showing.current, p = latest.current.places.find((x) => x.scene.id === id), wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), over = () => turn !== showing.current
    if (!p) return
    const from = Math.max(0, p.start - 0.7), to = Math.min(p.start + 1.1, p.start + p.length - 0.05)
    peek.current = null
    if (useWork.getState().ready) seek(from)
    useWork.setState({ time: from, playing: false })
    // It loads again for the change, and its scenes settle a moment after it says it is ready.
    for (let i = 0, calm = 0; i < 150 && calm < 9; i++) { await wait(100); if (over()) return; calm = useWork.getState().ready ? calm + 1 : 0 }
    if (over() || !player.current?.paused || Math.abs(useWork.getState().time - from) > 0.05) return
    player.current.play()
    for (let i = 0; i < 100; i++) { await wait(30); if (over() || player.current?.paused) return; if (useWork.getState().time >= to) { player.current?.pause(); return } }
  }
  /** The editor that makes scenes. Without one a scene is still added, as a stand-in. */
  const editor = async () => {
    const id = await choice.start()
    if (id && choice.ready) return id
    if (!choice.ready) toast.info('Sign in to an editor to make scenes', { id: 'compose-editor' })
    return null
  }
  return {
    project, view, selected, scene: view.scenes.find((s) => s.id === selected) ?? null, choice, places, select, run,
    add: async (what, shown) => {
      const editorId = await editor(), { view: shownNow, selected: on } = latest.current
      // Several can be on their way at once, all without an id, so the newest is known by its place.
      const after = on === NEW_SCENE ? newest.current.at : shownNow.scenes.findIndex((s) => s.id === on)
      await run({ do: 'add', ...what, ...(after >= 0 ? { index: after + 1 } : {}), ...(editorId ? { editorId } : {}) }, shown)
    },
    make: async (sceneId, kind, note) => { const editorId = await editor(); if (editorId) await run({ do: 'make', sceneId, kind, note, editorId }) },
    join: async (id, join, show) => { const at = id ?? show; if (await run({ do: 'join', sceneId: id, join }) && at && !matchMedia('(prefers-reduced-motion: reduce)').matches) void showJoin(at) },
    remove: async (sceneId) => {
      const index = view.scenes.findIndex((s) => s.id === sceneId), found = view.scenes[index]
      if (!found) return
      const { still: _still, problem: _problem, making: _making, clip: _clip, ...scene } = found
      if (!(await run({ do: 'remove', sceneId }))) return
      setSelected(null)
      toast('Removed', { id: 'compose-removed', action: { label: 'Undo', onClick: () => void run({ do: 'restore', scene, index }) } })
    }
  }
}
