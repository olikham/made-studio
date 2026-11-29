import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileText, Film, FolderOpen, Images, Music, Star, Trash2, Type, Upload, Clapperboard } from 'lucide-react'
import type { Asset, AssetKind } from '@shared/types'
import { api, attempt, bytes, cx, timecode, useApp } from '../lib'
import { Button, ContextMenu, Dialog, Empty, Field, IconButton, Input, Page, Select, type MenuEntry } from '../ui'
import { droppedPaths, importPaths } from './actions'

export const KIND_ICON: Record<AssetKind, typeof Film> = { video: Film, image: Images, audio: Music, font: Type, document: FileText, other: FileText }

export function useAssets(projectId: string | null) {
  const [assets, setAssets] = useState<Asset[] | null>(null)
  const reload = useCallback(async () => {
    setAssets((await attempt(() => api('assets.list', { projectId }), 'Could not list assets')) ?? [])
  }, [projectId])
  useEffect(() => {
    void reload()
    window.addEventListener('studio:assets', reload)
    return () => window.removeEventListener('studio:assets', reload)
  }, [reload])
  return { assets, reload }
}

export function assetMenu(a: Asset, path: string | null, reload: () => void): MenuEntry[] {
  return [
    { label: a.favourite ? 'Remove favourite' : 'Add to favourites', icon: Star, onSelect: () => void api('assets.update', { id: a.id, favourite: !a.favourite }).then(reload) },
    { label: 'Reveal in File Explorer', icon: FolderOpen, disabled: !path || a.missing, onSelect: () => void attempt(() => api('shell.reveal', { path: path! })) },
    'separator',
    { label: 'Move to Recycle Bin', icon: Trash2, danger: true, onSelect: () => { if (confirm(`Move ${a.name} to the Recycle Bin? Compositions that use it will show it as missing.`)) void attempt(() => api('assets.remove', { id: a.id }), 'Not removed').then(reload) } }
  ]
}

export function AssetsPage() {
  const { projects, projectId } = useApp()
  const { assets, reload } = useAssets(null)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<'all' | 'favourite' | AssetKind>('all')
  const [selected, setSelected] = useState<Asset | null>(null)
  const [target, setTarget] = useState(projectId ?? '')
  const [limit, setLimit] = useState(120)
  const into = projects.find((p) => p.id === target) ?? projects[0]
  const owner = (a: Asset) => projects.find((p) => p.id === a.projectId)
  const pathOf = (a: Asset) => (owner(a) ? `${owner(a)!.dir}\\${a.relPath.replaceAll('/', '\\')}` : null)

  const shown = useMemo(() => (assets ?? []).filter((a) =>
    (kind === 'all' || (kind === 'favourite' ? a.favourite : a.kind === kind)) &&
    `${a.name} ${a.licence} ${owner(a)?.name ?? ''}`.toLowerCase().includes(query.toLowerCase())), [assets, kind, query, projects])

  const add = async (paths: string[]) => { if (into) await importPaths(into.id, paths) }

  return (
    <Page title="Assets" actions={<>
      <Input aria-label="Search assets" placeholder="Search" className="w-48" value={query} onChange={(e) => setQuery(e.target.value)} />
      <Select label="Asset type" className="w-32" value={kind} onChange={setKind}
        options={[{ value: 'all', label: 'All types' }, { value: 'favourite', label: 'Favourites' }, ...(['video', 'image', 'audio', 'font', 'document'] as const).map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))]} />
      {into && <Select label="Import into project" className="w-48" value={into.id} onChange={setTarget} options={projects.map((p) => ({ value: p.id, label: p.name }))} />}
      <Button variant="primary" icon={Upload} disabled={!into} onClick={async () => add(await api('dialog.files', { title: 'Import assets' }))}>Import</Button>
    </>}>
      <div className="h-full min-h-0 overflow-auto" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void add(droppedPaths(e.dataTransfer.files)) }}>
        {assets === null ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 p-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton h-36 rounded-md" />)}</div>
        ) : !shown.length ? (
          <Empty icon={Images} title={assets.length ? 'No assets match' : 'No assets yet'}>
            {into ? 'Drop files here or use Import. Each asset is stored inside the chosen project.' : 'Create a project first, then import footage into it.'}
          </Empty>
        ) : (
          <>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 p-4">
              {shown.slice(0, limit).map((a) => {
                const Icon = KIND_ICON[a.kind]
                return (
                  <ContextMenu key={a.id} items={assetMenu(a, pathOf(a), reload)}>
                    <button type="button" onClick={() => setSelected(a)} className="w-full overflow-hidden rounded-md border border-line bg-raised text-left [content-visibility:auto] hover:border-line-strong">
                      <span className="flex h-28 items-center justify-center bg-stage">
                        {a.thumbUrl ? <img src={a.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain" /> : <Icon size={22} strokeWidth={1.5} className="text-fg-4" />}
                      </span>
                      <span className="block px-2 py-1.5">
                        <span className="flex items-center gap-1.5"><span className="flex-1 truncate">{a.name}</span>{a.favourite && <Star size={12} className="fill-accent text-accent" aria-label="Favourite" />}</span>
                        <span className={cx('tnum block truncate text-2xs', a.missing ? 'text-bad' : 'text-fg-3')}>{a.missing ? 'Missing from disk' : `${bytes(a.size)}${a.duration ? ` · ${timecode(a.duration, false)}` : ''} · ${owner(a)?.name ?? ''}`}</span>
                      </span>
                    </button>
                  </ContextMenu>
                )
              })}
            </div>
            {shown.length > limit && <div className="flex justify-center pb-4"><Button onClick={() => setLimit(limit + 120)}>Show more ({shown.length - limit} remaining)</Button></div>}
          </>
        )}
      </div>
      <Dialog open={!!selected} onClose={() => { setSelected(null); void reload() }} width={640} title={selected?.name ?? ''}
        footer={selected && <>
          <IconButton label="Reveal in File Explorer" icon={FolderOpen} disabled={selected.missing} onClick={() => void attempt(() => api('shell.reveal', { path: pathOf(selected)! }))} />
          <span className="flex-1" />
          <Button icon={Clapperboard} onClick={() => useApp.getState().go('workspace', selected.projectId)}>Open project</Button>
        </>}>
        {selected && (
          <div className="space-y-3">
            <div className="flex max-h-80 items-center justify-center rounded-md bg-stage">
              {selected.missing ? <p className="p-8 text-bad">This file is missing. Put it back at {selected.relPath}, or import it again.</p>
                : selected.kind === 'video' ? <video src={selected.url!} controls className="max-h-80 w-full" />
                : selected.kind === 'audio' ? <audio src={selected.url!} controls className="m-6 w-full" />
                : selected.kind === 'image' ? <img src={selected.url!} alt={selected.name} className="max-h-80" />
                : <p className="p-8 text-fg-3">No preview for this file type.</p>}
            </div>
            <dl className="selectable grid grid-cols-[110px_1fr] gap-y-1 text-xs">
              {[['Size', bytes(selected.size)], ['Dimensions', selected.width ? `${selected.width}×${selected.height}` : '—'], ['Duration', selected.duration ? timecode(selected.duration) : '—'],
                ['In project', selected.relPath], ['Imported from', selected.sourcePath], ['Used by', owner(selected)?.name ?? '—']].map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-fg-3">{k}</dt><dd className="break-all">{v}</dd></div>
              ))}
            </dl>
            <Field label="Licence and source"><Input defaultValue={selected.licence} placeholder="Client supplied, licence name, source URL" onBlur={(e) => void api('assets.update', { id: selected.id, licence: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>
    </Page>
  )
}
