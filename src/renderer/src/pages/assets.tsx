import { useCallback, useEffect, useState } from 'react'
import { FileText, Film, FolderOpen, Images, Music, Plus, RefreshCw, Star, Trash2, Type } from 'lucide-react'
import type { Asset, AssetKind } from '@shared/types'
import { api, attempt, useApp } from '../lib'
import { Button, IconButton, Page, type MenuEntry } from '../ui'
import { addToLibrary, LibraryBrowser } from './asset-library'

export const KIND_ICON: Record<AssetKind, typeof Film> = { video: Film, image: Images, audio: Music, font: Type, document: FileText, other: FileText }

/** The files one project holds (its own copies, in its assets folder). */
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

/** One library for every project: fonts, reference videos, footage, images, music and sound effects. */
export function AssetsPage() {
  const folder = useApp((s) => s.settings?.libraryDir ?? '')
  return (
    <Page title="Media" bare actions={<>
      <IconButton label="Look for new files" icon={RefreshCw} className="size-9" onClick={() => void attempt(() => api('library.scan'), 'Could not read the folder')} />
      <IconButton label="Open the library folder" icon={FolderOpen} title={folder} className="size-9" onClick={() => void attempt(() => api('library.reveal', {}), 'Could not open the folder')} />
      <Button variant="primary" icon={Plus} aria-label="Add files" onClick={() => void addToLibrary()}>Add</Button>
    </>}>
      <LibraryBrowser />
    </Page>
  )
}
