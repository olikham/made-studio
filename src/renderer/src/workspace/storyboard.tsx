/** Storyboard: studio/STORYBOARD.md as editable scene columns. The file stays the source of truth. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Clapperboard, Crosshair, Hammer, Plus, Sparkles, Trash2 } from 'lucide-react'
import { SCENE_FIELDS, SCENE_STATUSES, type Project, type Scene, type SceneField, type Storyboard as Board } from '@shared/types'
import { blankScene } from '@shared/formats'
import { api, attempt, cx, timecode } from '../lib'
import { Button, Empty, IconButton, Input, Select, Spinner, Textarea } from '../ui'
import { seek, useWork } from './store'

const LABELS: Record<SceneField, string> = { dialogue: 'Dialogue', visuals: 'Visuals', animation: 'Animation', sound: 'Sound', transition: 'Transition', assets: 'Assets', notes: 'Notes' }
const STATUS_LABEL = { planned: 'Planned', built: 'Built', approved: 'Approved' } as const

/** The instruction for building one scene, in plain words the editor can act on. */
export function sceneBrief(scene: Scene, index: number): string {
  const lines = SCENE_FIELDS.filter((f) => scene[f].trim()).map((f) => `- ${LABELS[f]}: ${scene[f].trim().replace(/\n/g, ' ')}`)
  return `Build scene ${index + 1} "${scene.title}" from studio/STORYBOARD.md (${scene.start}s to ${scene.end}s).\n${lines.join('\n')}\nWhen it is built, set its Status in studio/STORYBOARD.md to built. Then run hyperframes check.`
}

export function Storyboard({ project }: { project: Project }) {
  const version = useWork((w) => w.version)
  const busy = useWork((w) => w.busy)
  const duration = useWork((w) => w.duration) || project.duration
  const [board, setBoard] = useState<Board | null>(null)
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved')
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async () => {
    const next = await attempt(() => api('storyboard.get', { projectId: project.id }), 'Could not read the storyboard')
    if (next) setBoard(next)
  }, [project.id])
  // An editor may rewrite the file; reload it unless there are unsaved changes here.
  useEffect(() => { if (!dirty.current) void load() }, [load, version])

  const save = useCallback(async (next: Board) => {
    setState('saving')
    try {
      const saved = await api('storyboard.save', { projectId: project.id, storyboard: { title: next.title, intro: next.intro, scenes: next.scenes } })
      dirty.current = false
      // Keep the local copy: the person may still be typing.
      setBoard((b) => (b ? { ...b, exists: true, updatedAt: saved.updatedAt } : saved))
      setState('saved')
    } catch {
      setState('error')
    }
  }, [project.id])

  const change = (next: Board, now = false) => {
    setBoard(next)
    dirty.current = true
    setState('dirty')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(next), now ? 0 : 700)
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  // Saving is refused while an editor holds the project; retry once it is free.
  useEffect(() => { if (!busy && state === 'error' && board) void save(board) }, [busy])

  if (!board) return <Spinner label="Reading the storyboard" />
  const scene = (i: number, patch: Partial<Scene>) => change({ ...board, scenes: board.scenes.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const move = (i: number, by: number) => {
    const scenes = [...board.scenes]
    const [item] = scenes.splice(i, 1)
    scenes.splice(i + by, 0, item)
    change({ ...board, scenes }, true)
  }
  const add = () => {
    const start = board.scenes.at(-1)?.end ?? 0
    change({ ...board, scenes: [...board.scenes, blankScene(board.scenes.length, start, Math.min(duration, start + 2) > start ? Math.min(duration, start + 2) : start + 2)] }, true)
  }
  const draft = () => useWork.setState({ draft: 'Draft a storyboard for this video in studio/STORYBOARD.md, one section per scene, filling the target duration. Do not edit the composition.' })
  const role = (r: string) => { localStorage.setItem('role', r); window.dispatchEvent(new CustomEvent('studio:role', { detail: r })) }

  if (!board.exists && !board.scenes.length) {
    return (
      <Empty icon={Clapperboard} title="No storyboard yet"
        action={<>
          <Button icon={Sparkles} onClick={() => { role('storyboard'); draft() }}>Draft with the editor</Button>
          <Button icon={Plus} onClick={() => {
            const third = Math.round((duration / 3) * 10) / 10
            change({ ...board, title: project.name, scenes: [0, 1, 2].map((i) => ({ ...blankScene(i, i * third, i === 2 ? duration : (i + 1) * third), title: ['Hook', 'Message', 'End card'][i] })) }, true)
          }}>Start one by hand</Button>
        </>}>
        Plan the video scene by scene. It is saved as studio/STORYBOARD.md, which editors read and update.
      </Empty>
    )
  }

  const total = board.scenes.reduce((n, s) => Math.max(n, s.end), 0)
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="storyboard">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-2">
        <Input aria-label="Storyboard title" className="!h-6 w-56" value={board.title} onChange={(e) => change({ ...board, title: e.target.value })} />
        <span className="tnum text-2xs text-fg-3">{board.scenes.length} scenes · {timecode(total, false)} of {timecode(project.duration, false)}</span>
        <span role="status" className={cx('text-2xs', state === 'error' ? 'text-warn' : 'text-fg-4')}>
          {state === 'saving' ? 'Saving' : state === 'dirty' ? 'Unsaved' : state === 'error' ? (busy ? 'Saving paused while the project is busy' : 'Not saved') : 'Saved to studio/STORYBOARD.md'}
        </span>
        <span className="flex-1" />
        <Button size="sm" icon={Sparkles} onClick={() => { role('storyboard'); useWork.setState({ draft: 'Revise studio/STORYBOARD.md: tighten the pacing and make sure every scene has visuals, animation and sound. Keep the scene format. Do not edit the composition.' }) }}>Revise with editor</Button>
        <Button size="sm" icon={Hammer} onClick={() => { role('motion'); useWork.setState({ range: null, draft: 'Build the video from studio/STORYBOARD.md, scene by scene, keeping each scene’s timing. Set each scene’s Status to built when done. Then run hyperframes check and fix errors.' }) }}>Build all scenes</Button>
        <Button size="sm" icon={Plus} onClick={add}>Add scene</Button>
      </div>
      <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto overflow-y-hidden p-2">
        {board.scenes.map((s, i) => (
          <section key={i} aria-label={`Scene ${i + 1}`} data-scene={i + 1} className="flex w-64 shrink-0 flex-col overflow-hidden rounded-md border border-line bg-chrome">
            <header className="flex flex-col gap-1.5 border-b border-line p-2">
              <div className="flex items-center gap-1">
                <span className="tnum w-5 text-2xs text-fg-4">{i + 1}</span>
                <Input aria-label={`Scene ${i + 1} title`} className="!h-6 flex-1 font-medium" value={s.title} onChange={(e) => scene(i, { title: e.target.value })} />
                <IconButton label="Delete scene" icon={Trash2} onClick={() => { if (confirm(`Delete scene ${i + 1}?`)) change({ ...board, scenes: board.scenes.filter((_, j) => j !== i) }, true) }} />
              </div>
              <div className="flex items-center gap-1">
                <Input aria-label={`Scene ${i + 1} start (seconds)`} type="number" step="0.1" min={0} className="tnum !h-6 w-16 font-mono text-2xs" value={s.start} onChange={(e) => scene(i, { start: Number(e.target.value) })} />
                <span className="text-fg-4">–</span>
                <Input aria-label={`Scene ${i + 1} end (seconds)`} type="number" step="0.1" min={0} className="tnum !h-6 w-16 font-mono text-2xs" value={s.end} onChange={(e) => scene(i, { end: Number(e.target.value) })} />
                <Select label={`Scene ${i + 1} status`} className="!h-6 flex-1 text-2xs" value={s.status} onChange={(status) => scene(i, { status })} options={SCENE_STATUSES.map((v) => ({ value: v, label: STATUS_LABEL[v] }))} />
              </div>
              <div className="flex items-center gap-0.5">
                <IconButton label="Go to scene" icon={Crosshair} onClick={() => seek(s.start)} />
                <IconButton label="Move left" icon={ArrowLeft} disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton label="Move right" icon={ArrowRight} disabled={i === board.scenes.length - 1} onClick={() => move(i, 1)} />
                <span className="flex-1" />
                <Button size="sm" icon={Hammer} onClick={() => { role('motion'); useWork.setState({ range: s.end > s.start ? [s.start, s.end] : null, draft: sceneBrief(s, i) }); seek(s.start) }}>Build scene</Button>
              </div>
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
              {SCENE_FIELDS.map((f) => (
                <label key={f} className="flex flex-col gap-0.5">
                  <span className="label">{LABELS[f]}</span>
                  <Textarea rows={f === 'visuals' || f === 'dialogue' ? 3 : 2} className="!resize-none text-xs" value={s[f]} onChange={(e) => scene(i, { [f]: e.target.value })} />
                </label>
              ))}
            </div>
          </section>
        ))}
        <button type="button" onClick={add} className="flex w-28 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line-strong text-xs text-fg-3 hover:bg-hover hover:text-fg">
          <Plus size={15} />Add scene
        </button>
      </div>
    </div>
  )
}
