import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Archive, Clapperboard, Copy, FileArchive, FolderOpen, Pencil, Trash2 } from 'lucide-react'
import { ARCHIVABLE, formatBytes } from '@shared/storage'
import type { Project, ProjectStatus } from '@shared/types'
import { api, attempt, useApp } from '../lib'
import { Button, Dialog, Input, type MenuEntry } from '../ui'

export async function setStatus(p: Project, status: ProjectStatus): Promise<void> {
  await attempt(() => api('projects.update', { id: p.id, patch: { status } }), 'Status not changed')
  await useApp.getState().loadProjects()
}

export async function importProject(): Promise<void> {
  const dir = await api('dialog.folder', { title: 'Choose a HyperFrames project folder' })
  if (!dir) return
  const project = await attempt(() => api('projects.import', { dir }), 'Import failed')
  if (project) { await useApp.getState().loadProjects(); useApp.getState().go('workspace', project.id) }
}

/** What can be done to a video from outside the editor, for Home and the list: its menu, and the dialogs the menu opens. */
export function useProjectActions(): { menu: (p: Project) => MenuEntry[]; dialogs: ReactNode } {
  const [renaming, setRenaming] = useState<Project | null>(null)
  const [removing, setRemoving] = useState<Project | null>(null)
  const [zipping, setZipping] = useState<Project | null>(null)
  const [zipBusy, setZipBusy] = useState(false)
  const [name, setName] = useState('')
  const reload = () => useApp.getState().loadProjects()
  const menu = (p: Project): MenuEntry[] => [
    { label: 'Open', icon: Clapperboard, onSelect: () => useApp.getState().go('workspace', p.id) },
    { label: 'Rename', icon: Pencil, onSelect: () => { setName(p.name); setRenaming(p) } },
    { label: 'Duplicate', icon: Copy, onSelect: async () => { if (await attempt(() => api('projects.duplicate', { id: p.id }), 'Could not duplicate')) { toast.success('Project duplicated'); await reload() } } },
    { label: 'Show folder', icon: FolderOpen, onSelect: () => void attempt(() => api('shell.openPath', { path: p.dir })) },
    p.status === 'archived'
      ? { label: 'Unarchive', icon: Archive, onSelect: () => void setStatus(p, 'editing') }
      : { label: 'Archive', icon: Archive, onSelect: () => void setStatus(p, 'archived') },
    ...(ARCHIVABLE.includes(p.status) ? [{ label: 'Archive to a zip…', icon: FileArchive, onSelect: () => setZipping(p) } as MenuEntry] : []),
    'separator',
    { label: 'Delete', icon: Trash2, danger: true, onSelect: () => setRemoving(p) }
  ]
  return { menu, dialogs: <>
      <Dialog open={!!renaming} onClose={() => setRenaming(null)} title="Rename project" description="The folder name stays the same."
        footer={<><Button variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={async () => {
          await attempt(() => api('projects.update', { id: renaming!.id, patch: { name } }), 'Not renamed'); setRenaming(null); await reload()
        }}>Rename</Button></>}>
        <Input autoFocus aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} />
      </Dialog>
      <Dialog open={!!removing} onClose={() => setRemoving(null)} title={`Delete ${removing?.name ?? 'project'}?`}
        description="Removing it from Made Studio deletes its conversation, markers and render history."
        footer={<>
          <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
          {[false, true].map((deleteFiles) => (
            <Button key={String(deleteFiles)} variant="danger" onClick={async () => {
              await attempt(() => api('projects.remove', { id: removing!.id, deleteFiles }), 'Not deleted'); setRemoving(null); await reload()
              if (useApp.getState().projectId === removing!.id) useApp.setState({ projectId: null })
            }}>{deleteFiles ? 'Delete and move files to Recycle Bin' : 'Remove, keep files'}</Button>
          ))}
        </>}>
        <p className="selectable font-mono text-xs break-all text-fg-3">{removing?.dir}</p>
      </Dialog>
      <Dialog open={!!zipping} onClose={() => { if (!zipBusy) setZipping(null) }} title={`Archive ${zipping?.name ?? 'project'} to a zip?`}
        description="Its files, checkpoint history, conversations and render list go into one zip in the archive folder. The zip is checked, then the project folder moves to the Recycle Bin and the project leaves this list. Restore it any time from Settings → Storage."
        footer={<>
          <Button variant="ghost" disabled={zipBusy} onClick={() => setZipping(null)}>Cancel</Button>
          <Button variant="primary" busy={zipBusy} onClick={async () => {
            const p = zipping!
            setZipBusy(true)
            const info = await attempt(() => api('storage.archive', { id: p.id }), 'Not archived')
            setZipBusy(false)
            if (!info) return
            setZipping(null)
            if (useApp.getState().projectId === p.id) useApp.setState({ projectId: null })
            await reload()
            toast.success(`${p.name} archived`, { description: `${formatBytes(info.size)} · ${info.path}` })
          }}>Archive</Button>
        </>}>
        <p className="text-xs text-fg-3">Installed packages and caches are left out; they are rebuilt when the project is restored.</p>
      </Dialog>
  </> }
}
