import { useEffect, useRef, useState } from 'react'
import { FileText, Images, Layers, LoaderCircle, Paperclip, ScrollText, SlidersHorizontal, Upload } from 'lucide-react'
import type { FootageLog } from '@shared/footage'
import { FOOTAGE_FOCUS, FootageBadge, FootageDialog, footageFocus } from './footage'
import type { Project, ProjectInput } from '@shared/types'
import { api, attempt, bytes, cx, timecode, useApp, useBusiness } from '../lib'
import { Button, ContextMenu, Empty, Field, IconButton, Input, Segmented, Select, Textarea } from '../ui'
import { assetMenu, KIND_ICON, useAssets } from '../pages/assets'
import { droppedPaths, importFootage, importPaths } from '../pages/actions'
import { seek, useWork } from './store'
import { ProjectParams } from '../params-ui'
import { LibraryBrowser } from '../pages/asset-library'
import { Blocks } from './blocks'
import { useRecords } from '../pages/business-ui'

function AssetList({ project }: { project: Project }) {
  const { assets, reload } = useAssets(project.id)
  const [over, setOver] = useState(false)
  const [log, setLog] = useState<FootageLog | null>(null)
  const footage = useWork((s) => s.footage)
  // A spoken moment picked in the command menu: open its clip's log at the line, and play it if it is in the cut.
  const [focusLine, setFocusLine] = useState<number | null>(null)
  useEffect(() => {
    const take = () => {
      const want = footageFocus.current
      const found = want && want.projectId === project.id ? footage?.logs.find((l) => l.relPath === want.relPath) : null
      if (!want || !found) return
      footageFocus.current = null
      setFocusLine(want.lineIndex)
      setLog(found)
      const text = found.lines[want.lineIndex]?.text
      const placed = footage?.film.find((f) => f.file === found.relPath && f.text === text)
      if (placed) seek(placed.start)
    }
    take()
    window.addEventListener(FOOTAGE_FOCUS, take)
    return () => window.removeEventListener(FOOTAGE_FOCUS, take)
  }, [footage, project.id])

  // New files arrive with the footage log: reload the list when logging ends so badges appear.
  useEffect(() => { if (footage && !footage.running) reload() }, [footage?.running])
  return (
    <div className={cx('flex h-full flex-col', over && assets?.length !== 0 && 'bg-accent-soft')}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void importPaths(project.id, droppedPaths(e.dataTransfer.files)) }}>
      {assets?.length !== 0 && (
        <div className="flex h-8 shrink-0 items-center justify-between px-3">
          <span className="tnum flex items-center gap-1.5 text-2xs text-fg-3" role="status">{assets ? `${assets.length} ${assets.length === 1 ? 'file' : 'files'}` : ''}
            {footage?.running && <span className="inline-flex items-center gap-1" title="Transcribing speech, finding shots and making overview sheets on this computer"><LoaderCircle size={11} className="spin" />logging footage</span>}</span>
          <Button size="sm" variant="ghost" icon={Upload} onClick={() => void importFootage(project.id)}>Import</Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto px-1.5 pb-2">
        {assets?.length === 0 && (
          <button type="button" onClick={() => void importFootage(project.id)}
            className={cx('m-1 flex flex-1 flex-col items-center justify-center gap-3 rounded-[12px] border border-dashed p-6 text-center transition-colors duration-150',
              over ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-hover')}>
            <Upload size={18} className="text-fg-3" />
            <span className="text-[13px] font-medium">Add your footage</span>
            <span className="max-w-52 text-2xs leading-relaxed text-fg-3">Drop clips, images, music or fonts here, or click to choose. The editor uses them in the cut.</span>
          </button>
        )}
        {assets?.map((a) => {
          const Icon = KIND_ICON[a.kind]
          const path = `${project.dir}\\${a.relPath.replaceAll('/', '\\')}`
          const attach = () => useWork.getState().attach({ relPath: a.relPath, url: a.thumbUrl })
          return (
            <ContextMenu key={a.id} items={[
              { label: 'Attach to prompt', icon: Paperclip, disabled: a.missing, onSelect: attach },
              ...(footage?.logs.some((l) => l.relPath === a.relPath) ? [{ label: 'Open footage log', icon: ScrollText, onSelect: () => setLog(footage.logs.find((l) => l.relPath === a.relPath)!) }] : []),
              ...assetMenu(a, path, reload)]}>
              <div data-asset={a.name} className="group flex h-12 items-center gap-2.5 rounded-[9px] px-1.5 hover:bg-hover">
                <span className="flex h-9 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-stage">
                  {a.thumbUrl ? <img src={a.thumbUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Icon size={14} className="text-fg-3" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs">{a.name}</span>
                  <span className={cx('tnum block truncate text-2xs', a.missing ? 'text-bad' : 'text-fg-3')}>{a.missing ? 'Missing from disk' : `${a.duration ? `${timecode(a.duration, false)} · ` : a.width ? `${a.width}×${a.height} · ` : ''}${bytes(a.size)}`}</span>
                </span>
                <FootageBadge relPath={a.relPath} onOpen={setLog} />
                <IconButton label="Attach to prompt" icon={Paperclip} disabled={a.missing} onClick={attach} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" />
              </div>
            </ContextMenu>
          )
        })}
      </div>
      <FootageDialog log={log} dir={project.dir} focus={focusLine} onClose={() => { setLog(null); setFocusLine(null) }} />
    </div>
  )
}

/** The project's own files, or the shared library to add from. */
function AssetsTab({ project }: { project: Project }) {
  const [source, setSource] = useState<'project' | 'library' | 'blocks'>(() => (localStorage.getItem('editor:assets') as 'library' | null) ?? 'project')
  const choose = (next: typeof source) => { setSource(next); localStorage.setItem('editor:assets', next) }
  useEffect(() => {
    const show = () => { if (footageFocus.current?.projectId === project.id) setSource('project') }
    show()
    window.addEventListener(FOOTAGE_FOCUS, show)
    return () => window.removeEventListener(FOOTAGE_FOCUS, show)
  }, [project.id])
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-3 pt-2 pb-1">
        <Segmented label="Asset source" value={source} onChange={choose} options={[{ value: 'project', label: 'Project' }, { value: 'library', label: 'Library' }, { value: 'blocks', label: 'Blocks' }]} />
      </div>
      <div className="min-h-0 flex-1">
        {source === 'project' ? <AssetList project={project} /> : source === 'blocks' ? <div className="h-full pt-1"><Blocks project={project} /></div>
          : <div className="h-full pt-1"><LibraryBrowser compact projectId={project.id} onAdded={(paths) => paths.forEach((relPath) => useWork.getState().attach({ relPath, url: null }))} /></div>}
      </div>
    </div>
  )
}

function Scenes() {
  const { timeline, time } = useWork()
  const clips = timeline?.tracks.flatMap((t) => t.clips).sort((a, b) => a.start - b.start || a.trackIndex - b.trackIndex) ?? []
  const files = [...new Set(clips.map((c) => c.file))]
  if (!clips.length) return <Empty icon={Layers} title="No scenes yet">Scenes and layers appear once the composition has timed clips.</Empty>
  return (
    <div className="h-full overflow-auto pb-2">
      {files.map((file) => (
        <div key={file}>
          <div className="sticky top-0 flex h-7 items-center bg-panel px-2 font-mono text-2xs text-fg-3">{file}</div>
          {clips.filter((c) => c.file === file).map((c) => {
            const live = time >= c.start && time < c.end
            return (
              <button key={c.id} type="button" onClick={() => seek(c.start)} onDoubleClick={() => useWork.setState({ range: [c.start, c.end] })}
                className={cx('flex h-7 w-full items-center gap-2 pr-2 text-left hover:bg-hover', c.nested ? 'pl-6' : 'pl-3')}>
                <span className={cx('size-1.5 shrink-0 rounded-full', live ? 'bg-accent' : 'bg-fg-4')} />
                <span className="min-w-0 flex-1 truncate text-xs">{c.label}</span>
                <span className="text-2xs text-fg-4">{c.tag}</span>
                <span className="tnum w-16 text-right font-mono text-[10px] text-fg-3">{c.start.toFixed(1)}–{c.end.toFixed(1)}</span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

const BRIEF: { key: keyof ProjectInput; label: string; rows?: number; type?: string }[] = [
  { key: 'brief', label: 'Client brief and script', rows: 7 }, { key: 'direction', label: 'Creative direction', rows: 4 },
  { key: 'brand', label: 'Brand guidelines', rows: 3 }, { key: 'description', label: 'Description', rows: 2 },
  { key: 'client', label: 'Client' }, { key: 'type', label: 'Project type' }, { key: 'deadline', label: 'Deadline', type: 'date' },
  { key: 'price', label: 'Price (£)', type: 'number' }, { key: 'duration', label: 'Target length (s)', type: 'number' }
]

function Brief({ project }: { project: Project }) {
  const business = useBusiness()
  const [saved, setSaved] = useState(false)
  useEffect(() => { if (!saved) return; const t = setTimeout(() => setSaved(false), 1600); return () => clearTimeout(t) }, [saved])
  const save = async (key: keyof ProjectInput, type: string | undefined, value: string) => {
    const next = type === 'number' ? Number(value) : value
    if (next === project[key]) return
    if (await attempt(() => api('projects.update', { id: project.id, patch: { [key]: next } }), 'Not saved')) {
      await useApp.getState().loadProjects()
      setSaved(true)
    }
  }
  const styles = useRecords('styles').items ?? []
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto px-3 pt-1 pb-3">
      <p role="status" className="text-2xs text-fg-3">{saved ? 'Saved' : 'Saves when you leave a field. Included in the agent context.'}</p>
      <Field label="Style" hint="The editor follows this style and studies its examples.">
        <Select label="Style" value={styles.some((s) => s.id === project.styleId) ? project.styleId : ''} onChange={(v) => void save('styleId', undefined, v)}
          options={[{ value: '', label: 'No saved style' }, ...styles.map((s) => ({ value: s.id, label: s.name }))]} />
      </Field>
      {BRIEF.filter((f) => business || (f.key !== 'client' && f.key !== 'price')).map((f) => (
        <Field key={f.key} label={f.key === 'brief' && !business ? 'Brief and script' : f.label}>
          {f.rows ? <Textarea rows={f.rows} defaultValue={String(project[f.key])} onBlur={(e) => void save(f.key, f.type, e.target.value)} />
            : <Input type={f.type ?? 'text'} step="any" defaultValue={String(project[f.key] || '')} onBlur={(e) => void save(f.key, f.type, e.target.value)} />}
        </Field>
      ))}
    </div>
  )
}

export function LeftPanel({ project }: { project: Project }) {
  const [tab, setTab] = useState<'assets' | 'scenes' | 'brief' | 'params'>('assets')
  const busy = useWork((s) => s.busy)
  // A spoken moment from the command menu lands on the assets list, where the footage logs open.
  useEffect(() => {
    const show = () => { if (footageFocus.current?.projectId === project.id) setTab('assets') }
    show()
    window.addEventListener(FOOTAGE_FOCUS, show)
    return () => window.removeEventListener(FOOTAGE_FOCUS, show)
  }, [project.id])
  // The four words need about 300px; a narrower panel shows the tabs as named icons instead of clipping them.
  const header = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const el = header.current
    if (!el) return
    const watch = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 300))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={header} data-testid="left-tabs" className="flex h-11 shrink-0 items-center overflow-hidden border-b border-line px-3.5">
        <Segmented plain iconsOnly={narrow} label="Left panel" value={tab} onChange={setTab} options={[{ value: 'assets', label: 'Assets', icon: Images }, { value: 'scenes', label: 'Scenes', icon: Layers }, { value: 'brief', label: 'Brief', icon: FileText }, { value: 'params', label: 'Parameters', icon: SlidersHorizontal }]} />
      </div>
      <div className="min-h-0 flex-1">
        {tab === 'assets' ? <AssetsTab project={project} /> : tab === 'scenes' ? <Scenes /> : tab === 'params' ? <ProjectParams projectId={project.id} busy={!!busy} /> : <Brief key={project.id} project={project} />}
      </div>
    </div>
  )
}
