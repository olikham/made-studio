import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Check, Clapperboard, Copy, FileText, Film, FolderOpen, FolderPlus, Images, Library, Music, Star, Tag, Trash2, Type, Upload, X } from 'lucide-react'
import type { Asset, AssetKind, Collection, LibraryFile } from '@shared/types'
import { api, attempt, bytes, cx, timecode, useApp } from '../lib'
import { Button, ContextMenu, Dialog, Empty, Field, IconButton, Input, Page, Segmented, Select, type MenuEntry } from '../ui'
import { droppedPaths, importPaths } from './actions'
import { parseTags } from './library-dialogs'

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
    { label: 'Move to Recycle Bin', icon: Trash2, danger: true, onSelect: () => { if (confirm(`Move ${a.name} to the Recycle Bin?${a.usedIn?.length ? ` It is used in ${a.usedIn.join(', ')}, which will show it as missing.` : ''}`)) void attempt(() => api('assets.remove', { id: a.id }), 'Not removed').then(reload) } }
  ]
}

/** "Used in 2 files", "Not used yet", or nothing when usage is unknown. */
export const usageText = (a: Asset) => (a.usedIn === null ? '' : a.usedIn.length ? `Used in ${a.usedIn.length} ${a.usedIn.length === 1 ? 'file' : 'files'}` : 'Not used yet')

type Filter = 'all' | 'favourite' | 'unused' | AssetKind

function Bulk({ count, onClear, onCopy, onTag, onCollect }: { count: number; onClear: () => void; onCopy: () => void; onTag: () => void; onCollect: () => void }) {
  return (
    <div role="toolbar" aria-label="Selected assets" className="sticky top-0 z-10 flex h-10 items-center gap-2 border-b border-line bg-panel px-4">
      <span className="tnum text-xs">{count} selected</span>
      <Button size="sm" icon={Copy} onClick={onCopy}>Copy to project</Button>
      <Button size="sm" icon={Tag} onClick={onTag}>Tag</Button>
      <Button size="sm" icon={FolderPlus} onClick={onCollect}>Add to collection</Button>
      <span className="flex-1" />
      <IconButton label="Clear selection" icon={X} onClick={onClear} />
    </div>
  )
}

function LibraryFolder({ into }: { into: string | undefined }) {
  const folder = useApp((s) => s.settings!.libraryDir)
  const [files, setFiles] = useState<LibraryFile[] | null>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => { void attempt(() => api('assets.library'), 'Could not read the library folder').then((f) => setFiles(f ?? [])) }, [folder])
  const shown = (files ?? []).filter((f) => `${f.folder} ${f.name}`.toLowerCase().includes(query.toLowerCase()))
  if (files === null) return <div className="space-y-1 p-4">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-8 rounded-sm" />)}</div>
  if (!files.length) return (
    <Empty big icon={Library} title="The library folder is empty or not set"
      action={<Button onClick={() => useApp.getState().go('settings')}>Choose a folder in Settings</Button>}>
      Keep stock music, sound effects, logos and B-roll in one folder ({folder || 'none set'}). It is read here, never changed.
    </Empty>
  )
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="library-folder">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
        <Input aria-label="Search the library folder" placeholder={`Search ${files.length} files`} className="w-64" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="selectable truncate text-2xs text-fg-3">{folder}</span>
        <span className="flex-1" />
        <Button variant="primary" icon={Upload} disabled={!picked.length || !into} onClick={async () => { await importPaths(into!, picked); setPicked([]) }}>Import {picked.length || ''} into project</Button>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto px-4 py-1">
        {shown.slice(0, 600).map((f) => {
          const Icon = KIND_ICON[f.kind]
          const on = picked.includes(f.path)
          return (
            <li key={f.path}>
              <label className="flex h-8 items-center gap-2.5 border-b border-line text-xs hover:bg-hover">
                <input type="checkbox" className="accent-(--accent)" checked={on} onChange={() => setPicked(on ? picked.filter((p) => p !== f.path) : [...picked, f.path])} />
                <Icon size={14} className="shrink-0 text-fg-3" />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="w-48 truncate text-2xs text-fg-3">{f.folder || '—'}</span>
                <span className="tnum w-20 text-right text-2xs text-fg-3">{bytes(f.size)}</span>
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function AssetsPage() {
  const { projects, projectId } = useApp()
  const { assets, reload } = useAssets(null)
  const [source, setSource] = useState<'projects' | 'library'>('projects')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<Filter>('all')
  const [collection, setCollection] = useState('all')
  const [collections, setCollections] = useState<Collection[]>([])
  const [selected, setSelected] = useState<Asset | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [action, setAction] = useState<'copy' | 'tag' | 'collect' | null>(null)
  const [target, setTarget] = useState(projectId ?? '')
  const [limit, setLimit] = useState(120)
  const into = projects.find((p) => p.id === target) ?? projects[0]
  const owner = (a: Asset) => projects.find((p) => p.id === a.projectId)
  const pathOf = (a: Asset) => (owner(a) ? `${owner(a)!.dir}\\${a.relPath.replaceAll('/', '\\')}` : null)
  const loadCollections = useCallback(() => void api('collections.list').then(setCollections), [])
  useEffect(loadCollections, [loadCollections])
  const refresh = () => { void reload(); loadCollections() }

  const shown = useMemo(() => (assets ?? []).filter((a) =>
    (kind === 'all' || (kind === 'favourite' ? a.favourite : kind === 'unused' ? a.usedIn?.length === 0 : a.kind === kind)) &&
    (collection === 'all' || a.collections.includes(collection)) &&
    `${a.name} ${a.licence} ${a.tags.join(' ')} ${owner(a)?.name ?? ''}`.toLowerCase().includes(query.toLowerCase())), [assets, kind, query, projects, collection])

  const add = async (paths: string[]) => { if (into) await importPaths(into.id, paths) }
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id])
  const current = collections.find((c) => c.id === collection)

  return (
    <Page title="Assets" actions={<>
      <Segmented label="Asset source" value={source} onChange={setSource} options={[{ value: 'projects', label: 'All projects' }, { value: 'library', label: 'Library folder' }]} />
      {source === 'projects' && <>
        <Input aria-label="Search assets" placeholder="Search names, tags, licences" className="w-52" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Select label="Asset type" className="w-32" value={kind} onChange={setKind}
          options={[{ value: 'all', label: 'All types' }, { value: 'favourite', label: 'Favourites' }, { value: 'unused', label: 'Not used yet' }, ...(['video', 'image', 'audio', 'font', 'document'] as const).map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))]} />
        <Select label="Collection" className="w-40" value={collection} onChange={setCollection}
          options={[{ value: 'all', label: 'All collections' }, ...collections.map((c) => ({ value: c.id, label: `${c.name} (${c.count})` }))]} />
        {current && <IconButton label={`Delete collection ${current.name}`} icon={Trash2} onClick={() => { if (confirm(`Delete the collection “${current.name}”? Its assets are not removed.`)) void api('collections.remove', { id: current.id }).then(() => { setCollection('all'); refresh() }) }} />}
      </>}
      {into && <Select label="Import into project" className="w-44" value={into.id} onChange={setTarget} options={projects.map((p) => ({ value: p.id, label: p.name }))} />}
      {source === 'projects' && <Button variant="primary" icon={Upload} disabled={!into} onClick={async () => add(await api('dialog.files', { title: 'Import assets' }))}>Import</Button>}
    </>}>
      {source === 'library' ? <LibraryFolder into={into?.id} /> : (
        <div className="h-full min-h-0 overflow-auto" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void add(droppedPaths(e.dataTransfer.files)) }}>
          {picked.length > 0 && <Bulk count={picked.length} onClear={() => setPicked([])} onCopy={() => setAction('copy')} onTag={() => setAction('tag')} onCollect={() => setAction('collect')} />}
          {assets === null ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 p-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton h-36 rounded-md" />)}</div>
          ) : !shown.length ? (
            <Empty big icon={Images} title={assets.length ? 'No assets match' : 'No assets yet'}>
              {into ? 'Drop files here or use Import. Each asset is stored inside the chosen project.' : 'Create a project first, then import footage into it.'}
            </Empty>
          ) : (
            <>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 p-4" data-testid="asset-grid">
                {shown.slice(0, limit).map((a) => {
                  const Icon = KIND_ICON[a.kind]
                  const on = picked.includes(a.id)
                  return (
                    <ContextMenu key={a.id} items={[{ label: on ? 'Deselect' : 'Select', icon: Check, onSelect: () => toggle(a.id) }, ...assetMenu(a, pathOf(a), refresh)]}>
                      <div data-asset-card={a.name} className={cx('group relative w-full overflow-hidden rounded-md border bg-raised text-left [content-visibility:auto]', on ? 'border-accent' : 'border-line hover:border-line-strong')}>
                        <input type="checkbox" aria-label={`Select ${a.name}`} checked={on} onChange={() => toggle(a.id)}
                          className={cx('absolute top-2 left-2 z-1 accent-(--accent)', !on && !picked.length && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')} />
                        <button type="button" onClick={(e) => (e.ctrlKey || picked.length ? toggle(a.id) : setSelected(a))} className="block w-full text-left">
                          <span className="flex h-28 items-center justify-center bg-stage">
                            {a.thumbUrl ? <img src={a.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain" /> : <Icon size={22} strokeWidth={1.5} className="text-fg-4" />}
                          </span>
                          <span className="block px-2 py-1.5">
                            <span className="flex items-center gap-1.5"><span className="flex-1 truncate">{a.name}</span>{a.favourite && <Star size={12} className="fill-accent text-accent" aria-label="Favourite" />}</span>
                            <span className={cx('tnum block truncate text-2xs', a.missing ? 'text-bad' : 'text-fg-3')}>{a.missing ? 'Missing from disk' : `${bytes(a.size)}${a.duration ? ` · ${timecode(a.duration, false)}` : ''} · ${owner(a)?.name ?? ''}`}</span>
                            <span className="mt-0.5 flex items-center gap-1 overflow-hidden text-2xs">
                              <span className={cx('shrink-0', a.usedIn?.length === 0 ? 'text-fg-4' : 'text-fg-3')}>{usageText(a)}</span>
                              {a.tags.slice(0, 3).map((t) => <span key={t} className="truncate rounded-sm bg-hover px-1 text-fg-3">{t}</span>)}
                            </span>
                          </span>
                        </button>
                      </div>
                    </ContextMenu>
                  )
                })}
              </div>
              {shown.length > limit && <div className="flex justify-center pb-4"><Button onClick={() => setLimit(limit + 120)}>Show more ({shown.length - limit} remaining)</Button></div>}
            </>
          )}
        </div>
      )}
      <AssetDetail asset={selected} owner={selected ? owner(selected)?.name : undefined} path={selected ? pathOf(selected) : null} collections={collections}
        onClose={() => { setSelected(null); refresh() }} />
      <BulkDialog action={action} ids={picked} collections={collections} onClose={(done) => { setAction(null); if (done) { setPicked([]); refresh() } }} />
    </Page>
  )
}

function AssetDetail({ asset, owner, path, collections, onClose }: { asset: Asset | null; owner?: string; path: string | null; collections: Collection[]; onClose: () => void }) {
  const [inside, setInside] = useState<string[]>([])
  useEffect(() => { if (asset) setInside(asset.collections) }, [asset?.id])
  if (!asset) return null
  const flip = async (c: Collection) => {
    const on = inside.includes(c.id)
    await attempt(() => api(on ? 'collections.removeItems' : 'collections.add', { id: c.id, assetIds: [asset.id] }), 'Not saved')
    setInside(on ? inside.filter((x) => x !== c.id) : [...inside, c.id])
  }
  return (
    <Dialog open onClose={onClose} width={680} title={asset.name}
      footer={<>
        <IconButton label="Reveal in File Explorer" icon={FolderOpen} disabled={asset.missing} onClick={() => void attempt(() => api('shell.reveal', { path: path! }))} />
        <span className="flex-1" />
        <Button icon={Clapperboard} onClick={() => useApp.getState().go('workspace', asset.projectId)}>Open project</Button>
      </>}>
      <div className="space-y-3">
        <div className="flex max-h-80 items-center justify-center rounded-md bg-stage">
          {asset.missing ? <p className="p-8 text-bad">This file is missing. Put it back at {asset.relPath}, or import it again.</p>
            : asset.kind === 'video' ? <video src={asset.url!} controls className="max-h-80 w-full" />
            : asset.kind === 'audio' ? <audio src={asset.url!} controls className="m-6 w-full" />
            : asset.kind === 'image' ? <img src={asset.url!} alt={asset.name} className="max-h-80" />
            : <p className="p-8 text-fg-3">No preview for this file type.</p>}
        </div>
        <dl className="selectable grid grid-cols-[110px_1fr] gap-y-1 text-xs">
          {[['Size', bytes(asset.size)], ['Dimensions', asset.width ? `${asset.width}×${asset.height}` : '—'], ['Duration', asset.duration ? timecode(asset.duration) : '—'],
            ['In project', `${owner ?? '—'} · ${asset.relPath}`], ['Imported from', asset.sourcePath],
            ['Used by', asset.usedIn === null ? '—' : asset.usedIn.length ? asset.usedIn.join(', ') : 'No composition file references it yet']].map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-fg-3">{k}</dt><dd className="break-all">{v}</dd></div>
          ))}
        </dl>
        <Field label="Tags" hint="Separate with commas. Search finds them.">
          <Input defaultValue={asset.tags.join(', ')} placeholder="logo, music, b-roll" onBlur={(e) => void attempt(() => api('assets.tag', { ids: [asset.id], tags: parseTags(e.target.value) }), 'Tags not saved')} />
        </Field>
        <Field label="Licence and source"><Input defaultValue={asset.licence} placeholder="Client supplied, licence name, source URL" onBlur={(e) => void api('assets.update', { id: asset.id, licence: e.target.value })} /></Field>
        {collections.length > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-label="Collections">
            {collections.map((c) => (
              <button key={c.id} type="button" aria-pressed={inside.includes(c.id)} onClick={() => void flip(c)}
                className={cx('flex h-6 items-center gap-1 rounded-sm border px-2 text-xs', inside.includes(c.id) ? 'border-accent text-fg' : 'border-line-strong text-fg-3 hover:text-fg')}>
                {inside.includes(c.id) && <Check size={12} className="text-accent" />}{c.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  )
}

function BulkDialog({ action, ids, collections, onClose }: { action: 'copy' | 'tag' | 'collect' | null; ids: string[]; collections: Collection[]; onClose: (done: boolean) => void }) {
  const projects = useApp((s) => s.projects).filter((p) => p.status !== 'archived')
  const [project, setProject] = useState('')
  const [tags, setTags] = useState('')
  const [collection, setCollection] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (action) { setProject(projects[0]?.id ?? ''); setTags(''); setCollection(collections[0]?.id ?? 'new'); setName(''); setBusy(false) } }, [action])
  const run = async () => {
    setBusy(true)
    let ok: unknown
    if (action === 'copy') {
      const result = await attempt(() => api('assets.copyTo', { ids, projectId: project }), 'Not copied')
      if (result) toast.success(`Copied ${result.added} ${result.added === 1 ? 'asset' : 'assets'}`, { description: result.skipped.slice(0, 3).join('\n') || undefined })
      ok = result
    } else if (action === 'tag') {
      ok = await attempt(() => api('assets.tag', { ids, tags: parseTags(tags) }).then(() => true), 'Tags not saved')
    } else {
      const target = collection === 'new' ? (await attempt(() => api('collections.create', { name }), 'Collection not created'))?.id : collection
      ok = target && await attempt(() => api('collections.add', { id: target, assetIds: ids }).then(() => true), 'Not added')
    }
    setBusy(false)
    if (ok) onClose(true)
  }
  const title = action === 'copy' ? `Copy ${ids.length} to another project` : action === 'tag' ? `Tag ${ids.length} assets` : `Add ${ids.length} to a collection`
  return (
    <Dialog open={!!action} onClose={() => onClose(false)} title={title}
      footer={<><Button variant="ghost" onClick={() => onClose(false)}>Cancel</Button><Button variant="primary" busy={busy} disabled={action === 'copy' ? !project : action === 'collect' ? collection === 'new' && !name.trim() : false} onClick={run}>{action === 'copy' ? 'Copy' : action === 'tag' ? 'Replace tags' : 'Add'}</Button></>}>
      {action === 'copy' && <Field label="Project" hint="Files are copied; the originals stay where they are."><Select label="Project" value={project} onChange={setProject} options={projects.map((p) => ({ value: p.id, label: p.name }))} /></Field>}
      {action === 'tag' && <Field label="Tags" hint="Separate with commas. Replaces the selected assets’ tags; leave empty to clear them."><Input autoFocus value={tags} onChange={(e) => setTags(e.target.value)} /></Field>}
      {action === 'collect' && <div className="flex flex-col gap-3">
        <Field label="Collection"><Select label="Collection" value={collection} onChange={setCollection} options={[...collections.map((c) => ({ value: c.id, label: c.name })), { value: 'new', label: 'New collection…' }]} /></Field>
        {collection === 'new' && <Field label="Name"><Input autoFocus value={name} maxLength={60} placeholder="Northwind brand kit" onChange={(e) => setName(e.target.value)} /></Field>}
      </div>}
    </Dialog>
  )
}
