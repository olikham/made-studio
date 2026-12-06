import { useEffect, useState } from 'react'
import { Check, FileText, Plus, X } from 'lucide-react'
import type { Project, Reference } from '@shared/types'
import type { Style } from '@shared/business'
import { api, attempt, cx, useApp } from '../lib'
import { Cover } from '../ui'
import { droppedPaths } from '../pages/actions'
import { useRecords } from '../pages/business-ui'

/** A still from an image or clip, or a quiet placeholder. */
function Thumb({ url, kind, name }: { url?: string | null; kind?: string; name: string }) {
  if (url && kind === 'image') return <img src={url} alt="" loading="lazy" className="size-full object-cover" />
  if (url && kind === 'video') return <video src={`${url}#t=0.5`} muted preload="metadata" className="size-full object-cover" />
  return <Cover name={name} className="size-full" />
}

/** What the editor should look at: reference images and clips, and the saved style it follows. */
export function References({ project }: { project: Project }) {
  const [refs, setRefs] = useState<Reference[] | null>(null)
  const [over, setOver] = useState(false)
  const styles = useRecords('styles').items
  useEffect(() => { void attempt(() => api('references.list', { projectId: project.id })).then((r) => setRefs(r ?? [])) }, [project.id])

  const add = async (paths?: string[]) => {
    const next = await attempt(() => api('references.add', { projectId: project.id, paths }), 'Could not add the references')
    if (next) setRefs(next)
  }
  const remove = async (name: string) => {
    const next = await attempt(() => api('references.remove', { projectId: project.id, name }), 'Could not remove it')
    if (next) setRefs(next)
  }
  const useStyle = async (style: Style) => {
    const styleId = project.styleId === style.id ? '' : style.id
    if (await attempt(() => api('projects.update', { id: project.id, patch: { styleId } }), 'Style not changed')) await useApp.getState().loadProjects()
  }

  return (
    <div className="flex flex-col gap-6 p-3" data-testid="start-edit">
      <section aria-label="References"
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void add(droppedPaths(e.dataTransfer.files)) }}>
        <h3 className="mb-2 flex h-6 items-center justify-between text-xs font-medium">References
          {!!refs?.length && <button type="button" onClick={() => void add()} className="flex items-center gap-1 text-2xs font-normal text-fg-3 hover:text-fg"><Plus size={12} />Add</button>}
        </h3>
        <div className={cx('grid grid-cols-3 gap-1.5 rounded-[10px] transition-colors duration-100', over && 'bg-accent-soft outline outline-1 outline-accent')} data-testid="references">
          {refs?.map((r) => (
            <div key={r.name} data-reference={r.name} title={r.name} className="group relative aspect-square overflow-hidden rounded-[8px] bg-stage">
              {r.kind === 'other' ? <span className="flex size-full items-center justify-center text-fg-3"><FileText size={16} /></span> : <Thumb url={r.url} kind={r.kind} name={r.name} />}
              <button type="button" aria-label={`Remove ${r.name}`} onClick={() => void remove(r.name)}
                className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-[oklch(0_0_0/65%)] text-[oklch(0.95_0_0)] opacity-0 transition-opacity duration-100 group-hover:opacity-100 focus-visible:opacity-100"><X size={11} /></button>
            </div>
          ))}
          {!!refs?.length && <button type="button" onClick={() => void add()} aria-label="Add references"
            className="flex aspect-square items-center justify-center rounded-[8px] border border-dashed border-line-strong text-fg-3 transition-colors duration-100 hover:border-fg-4 hover:text-fg"><Plus size={14} /></button>}
        </div>
        {refs && !refs.length && <button type="button" onClick={() => void add()}
          className="flex h-16 w-full items-center justify-center gap-2 rounded-[10px] border border-dashed border-line-strong text-xs text-fg-3 transition-colors duration-100 hover:border-fg-4 hover:text-fg"><Plus size={14} />Drop images or clips of the look you want</button>}
      </section>

      <section aria-label="Style">
        <h3 className="mb-2 flex h-6 items-center justify-between text-xs font-medium">Style
          <button type="button" onClick={() => useApp.getState().go('styles')} className="text-2xs font-normal text-fg-3 hover:text-fg">Manage</button>
        </h3>
        {styles && !styles.length && <p className="text-2xs text-fg-3">No saved styles yet.</p>}
        <ul className="flex flex-col gap-1" data-testid="style-choices">
          {styles?.map((s) => {
            const on = project.styleId === s.id
            const example = s.examples.find((e) => e.url && (e.kind === 'image' || e.kind === 'video'))
            return (
              <li key={s.id}>
                <button type="button" aria-pressed={on} data-style={s.name} onClick={() => void useStyle(s)}
                  className={cx('flex w-full items-center gap-2.5 rounded-[9px] border p-1.5 text-left transition-colors duration-100', on ? 'border-accent/60 bg-accent-soft' : 'border-transparent hover:bg-hover')}>
                  <span className="h-9 w-12 shrink-0 overflow-hidden rounded-[6px] bg-stage"><Thumb url={example?.url} kind={example?.kind} name={s.name} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs">{s.name}</span>
                    {s.summary && <span className="block truncate text-2xs text-fg-3">{s.summary}</span>}
                  </span>
                  {on && <Check size={14} className="mr-1 shrink-0 text-accent" />}
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
