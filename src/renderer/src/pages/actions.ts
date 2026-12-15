import { toast } from 'sonner'
import type { AttachedFolder } from '@shared/attachments'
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

/** Import files and folders into a project and attach them to the editor's next instruction. A folder stays one attachment. */
export async function importAndAttach(projectId: string, paths: string[], to: {
  attach: (file: { relPath: string; url: string | null }) => void
  attachFolder: (folder: AttachedFolder) => void
}): Promise<void> {
  if (!paths.length) return
  const id = toast.loading('Adding to the project')
  const result = await attempt(() => api('assets.import', { projectId, paths }), 'Not attached')
  toast.dismiss(id)
  if (!result) return
  window.dispatchEvent(new CustomEvent('studio:assets', { detail: projectId }))
  const all = await api('assets.list', { projectId })
  for (const { folder, files } of result.sources) {
    if (folder !== null) {
      if (files.length) to.attachFolder({ name: folder, files })
      else toast.warning(`Nothing to attach in ${folder}`, { description: 'It holds no video, image, audio, font or document files.' })
    } else for (const f of files) to.attach({ relPath: f.relPath, url: all.find((a) => a.relPath === f.relPath)?.thumbUrl ?? null })
  }
  // Files the project already had are attached all the same, so only the ones left out are worth a word.
  const left = result.skipped.filter((s) => !s.endsWith('already in this project'))
  if (left.length) toast.warning(`Left out ${left.length}`, { description: left.slice(0, 4).join('\n') })
}

export const droppedPaths = (list: FileList) => [...list].map((f) => window.studio.pathForFile(f)).filter(Boolean)
