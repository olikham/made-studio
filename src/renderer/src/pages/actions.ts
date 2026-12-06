import { toast } from 'sonner'
import { api, attempt } from '../lib'

export async function importPaths(projectId: string, paths: string[]): Promise<void> {
  if (!paths.length) return
  const id = toast.loading(`Importing ${paths.length === 1 ? 'file' : `${paths.length} items`}`)
  const result = await attempt(() => api('assets.import', { projectId, paths }), 'Import failed')
  toast.dismiss(id)
  if (!result) return
  if (result.added) toast.success(`Imported ${result.added} ${result.added === 1 ? 'asset' : 'assets'}`)
  if (result.skipped.length) toast.warning(`Skipped ${result.skipped.length}`, { description: result.skipped.slice(0, 4).join('\n') })
  window.dispatchEvent(new CustomEvent('studio:assets', { detail: projectId }))
}

export async function importFootage(projectId: string): Promise<void> {
  await importPaths(projectId, await api('dialog.files', { title: 'Import footage, images, audio or fonts' }))
}

/** Import files into a project and attach them to the editor's next instruction. */
export async function importAndAttach(projectId: string, paths: string[], attach: (file: { relPath: string; url: string | null }) => void): Promise<void> {
  if (!paths.length) return
  await attempt(() => api('assets.import', { projectId, paths }), 'Import failed')
  window.dispatchEvent(new CustomEvent('studio:assets', { detail: projectId }))
  const all = await api('assets.list', { projectId })
  for (const a of all.filter((x) => paths.includes(x.sourcePath))) attach({ relPath: a.relPath, url: a.thumbUrl })
}

export const droppedPaths = (list: FileList) => [...list].map((f) => window.studio.pathForFile(f)).filter(Boolean)
