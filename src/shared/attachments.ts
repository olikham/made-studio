/** What an instruction carries besides its words: single files, and whole folders. */

/** A file of an attached folder: where its copy is in the project, and where it sat in the folder. */
export interface FolderFile { relPath: string; from: string }
export interface AttachedFolder { name: string; files: FolderFile[] }

export const MAX_ATTACHMENTS = 100
export const MAX_FOLDERS = 8
/** Imports stop at this many files, so a folder never holds more. */
export const MAX_FOLDER_FILES = 500

/** Adds a file once. A full list comes back unchanged: an earlier file is never dropped to make room. */
export function addAttachment<T extends { relPath: string }>(list: T[], file: T): T[] {
  return list.length >= MAX_ATTACHMENTS || list.some((a) => a.relPath === file.relPath) ? list : [...list, file]
}

/** Adds a folder. Attaching the same one again replaces it, so files added to it since are included. */
export function addFolder(list: AttachedFolder[], folder: AttachedFolder): AttachedFolder[] {
  const paths = new Set(folder.files.map((f) => f.relPath))
  const at = list.findIndex((f) => f.name === folder.name && f.files.some((x) => paths.has(x.relPath)))
  if (at >= 0) return list.map((f, i) => (i === at ? folder : f))
  return list.length >= MAX_FOLDERS ? list : [...list, folder]
}

export const folderLabel = (folder: AttachedFolder) => `${folder.name} (${folder.files.length} ${folder.files.length === 1 ? 'file' : 'files'})`
