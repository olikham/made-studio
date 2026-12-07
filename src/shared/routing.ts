/** Which editor does the work: Claude edits video here; ChatGPT does research and drafts. Pure. */
import type { Editor } from './types'

/**
 * The editor a project should use. A saved choice or the default editor wins; otherwise a signed-in
 * Claude editor, then any signed-in editor, then any Claude editor. `manual` when there is none.
 */
export function preferredEditorId(editors: Pick<Editor, 'id' | 'provider' | 'signedIn'>[], saved: string | null, fallback: string, manual: string): string {
  if (saved === manual) return manual
  const pick = [saved, fallback].map((id) => editors.find((e) => e.id === id)).find(Boolean)
  const claude = editors.filter((e) => e.provider === 'claude')
  return (pick ?? claude.find((e) => e.signedIn) ?? editors.find((e) => e.signedIn) ?? claude[0] ?? editors[0])?.id ?? manual
}
