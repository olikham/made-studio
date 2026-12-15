/** The references a video follows, as the conversation shows them. Choosing happens in the large picker. */
import { useEffect, useState, type DragEvent } from 'react'
import { Check, ChevronDown, Images, Palette, Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { Style } from '@shared/style'
import type { Project, Reference } from '@shared/types'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Menu } from '../ui'
import { startNewStyle, StyleChoices } from '../style-choice'
import { useRecords } from '../pages/business-ui'
import { Picture, ReferencePicker, Rows, rowStyle, useShape, type PickerResult } from './reference-picker'

/** The video's references, and the picker that changes them. */
export function useReferences(project: Project) {
  const [refs, setRefs] = useState<Reference[] | null>(null)
  const [open, setOpen] = useState(false)
  const [dropped, setDropped] = useState<File[]>([])
  const styles = useRecords('styles').items ?? []
  useEffect(() => { setRefs(null); void attempt(() => api('references.list', { projectId: project.id })).then((r) => setRefs(r ?? [])) }, [project.id])
  const choose = (files: File[] = []) => { setDropped(files); setOpen(true) }
  // Asked for from the menu, or from another page before this editor was open.
  useEffect(() => {
    const on = () => { sessionStorage.removeItem('open-references'); choose() }
    if (sessionStorage.getItem('open-references') === project.id) on()
    window.addEventListener('studio:references', on)
    return () => window.removeEventListener('studio:references', on)
  }, [project.id])

  /** Saved at once: there is no second step to miss. */
  const setStyle = async (styleId: string) => {
    if (styleId === (project.styleId ?? '')) return true
    if (!(await attempt(() => api('projects.update', { id: project.id, patch: { styleId } }), 'Style not changed'))) return false
    await useApp.getState().loadProjects()
    const name = styles.find((s) => s.id === styleId)?.name
    toast.success(name ? `This video now follows ${name}` : 'This video follows no style', { description: 'The editor uses it from your next message.' })
    return true
  }
  const apply = async ({ add, remove, styleId }: PickerResult) => {
    if (add.length) {
      const next = await attempt(() => api('references.add', { projectId: project.id, paths: add }), 'Could not add the references')
      if (!next) return false
      setRefs(next)
    }
    for (const name of remove) {
      const next = await attempt(() => api('references.remove', { projectId: project.id, name }), `Could not remove ${name}`)
      if (!next) return false
      setRefs(next)
    }
    return setStyle(styleId)
  }
  const picker = refs && <ReferencePicker open={open} onClose={() => setOpen(false)} project={project} refs={refs} dropped={dropped} onApply={apply} />
  return { refs, styles, styleId: styles.some((s) => s.id === project.styleId) ? project.styleId! : '', setStyle, choose, picker }
}

type Shown = { refs: Reference[]; styles: Style[]; styleId: string; onStyle: (id: string) => void; onChoose: (files?: File[]) => void }

/** Files dropped here open the picker with those files chosen. */
function useDrop(onChoose: Shown['onChoose']) {
  const [over, setOver] = useState(false)
  return {
    over,
    drop: {
      onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) },
      onDrop: (e: DragEvent) => { e.preventDefault(); setOver(false); onChoose([...e.dataTransfer.files]) }
    }
  }
}

function BoardTile({ item, onClick }: { item: Reference; onClick: () => void }) {
  const [hover, setHover] = useState(false)
  const [shape, setShape] = useShape(item)
  return (
    <li style={rowStyle(shape, 200)} className="min-w-0">
      <button type="button" aria-label={`Change references: ${item.name}`} title={item.name} onClick={onClick} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
        className="relative block w-full overflow-hidden rounded-lg bg-stage" style={{ aspectRatio: shape }}><Picture item={item} playing={hover} onShape={setShape} /></button>
    </li>
  )
}

/** Before the first message, the style and the references have the middle of the editor to themselves. */
export function ReferenceBoard({ refs, styles, styleId, onStyle, onChoose }: Shown) {
  const { over, drop } = useDrop(onChoose)
  return (
    <div data-testid="start-edit" {...drop} className={cx('flex min-h-full flex-col gap-5 p-4', over && 'bg-accent-soft')}>
      <section aria-label="Style">
        <h3 className="mb-2 text-lg font-semibold tracking-[-0.01em]">Style <span className="text-xs font-normal tracking-normal text-fg-3">Click one and this video follows it</span></h3>
        <StyleChoices label="Choose a style" min={140} styles={styles} value={styleId} onChange={onStyle} onNew={startNewStyle} />
      </section>
      <section aria-label="References" className="flex flex-1 flex-col">
        <div className="mb-2 flex min-h-8 items-center gap-3">
          <h3 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-[-0.01em]">References <span className="text-xs font-normal tracking-normal text-fg-3">The editor studies how they look and move</span></h3>
          {refs.length > 0 && <Button size="lg" icon={Images} onClick={() => onChoose()}>Change references</Button>}
        </div>
        {refs.length ? <Rows label="Chosen references">{refs.map((r) => <BoardTile key={r.name} item={r} onClick={() => onChoose()} />)}</Rows> : (
          <div className={cx('flex min-h-32 flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-4 text-center', over ? 'border-accent' : 'border-line-strong')}>
            <p className="text-sm text-fg-2">Show the editor the look you want. Choose videos and images you love, or drop them here.</p>
            <Button size="lg" variant="primary" icon={Plus} onClick={() => onChoose()}>Add references</Button>
          </div>
        )}
      </section>
    </div>
  )
}

const STRIP = 5

/** Once the conversation is going, both stay in sight just above the message box. */
export function ReferenceStrip({ refs, styles, styleId, onStyle, onChoose }: Shown) {
  const { over, drop } = useDrop(onChoose)
  const more = refs.length - STRIP
  const style = styles.find((s) => s.id === styleId)
  return (
    <section aria-label="Style and references" data-testid="reference-strip" {...drop}
      className={cx('mb-2 flex items-center gap-2 rounded-[12px] border p-1.5 transition-colors duration-100', over ? 'border-accent bg-accent-soft' : 'border-line-strong')}>
      {refs.length > 0 && (
        <button type="button" aria-label={`Change references, ${refs.length} chosen`} onClick={() => onChoose()} className="flex min-w-0 shrink gap-1 overflow-hidden rounded-md">
          {refs.slice(0, STRIP).map((r, i) => (
            <span key={r.name} title={r.name} className="relative h-20 w-14 shrink-0 overflow-hidden rounded-md bg-stage">
              <Picture item={r} />
              {i === STRIP - 1 && more > 0 && <span className="tnum absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/65%)] text-xs font-medium text-[oklch(0.95_0_0)]">+{more + 1}</span>}
            </span>
          ))}
        </button>
      )}
      <span className="min-w-0 flex-1" />
      <div className={cx('flex min-w-0 gap-1.5', refs.length > 0 && 'flex-col items-stretch')}>
        <Menu align="end" trigger={
          <button type="button" aria-label={`Style: ${style?.name ?? 'none'}`} className={cx('inline-flex h-8 max-w-56 min-w-36 items-center gap-1.5 rounded-[9px] border px-3 text-left transition-colors duration-100',
            style ? 'border-accent/60 bg-accent-soft hover:border-accent' : 'border-line-strong bg-raised/55 hover:border-fg-4')}>
            <Palette size={14} strokeWidth={1.75} className={cx('shrink-0', style && 'text-accent')} />
            <span className="min-w-0 flex-1 truncate font-medium">{style?.name ?? 'Choose a style'}</span><ChevronDown size={13} className="shrink-0 text-fg-3" />
          </button>} items={[
          ...styles.map((s) => ({ label: s.name, icon: s.id === styleId ? Check : undefined, onSelect: () => onStyle(s.id) })),
          { label: 'No style', icon: style ? undefined : Check, onSelect: () => onStyle('') },
          'separator' as const,
          { label: 'Make a new style', icon: Plus, onSelect: startNewStyle }
        ]} />
        <Button size="lg" icon={refs.length ? Images : Plus} onClick={() => onChoose()}>{refs.length ? 'References' : 'Add references'}</Button>
      </div>
    </section>
  )
}
