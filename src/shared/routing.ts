/** Which editor does the work, until the user picks another. Pure. */
import type { Editor, Provider } from './types'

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

/**
 * Every other action that uses a plan, with the kind of editor it starts on. The user can pick any editor for
 * each; what they used last is kept in `settings.editorFor` under these names.
 */
export const EDITOR_ACTIONS = {
  scene: 'claude', split: 'claude', learn: 'claude', style: 'claude', hookVariants: 'claude', version: 'claude',
  listing: 'codex', reply: 'codex', research: 'codex', outreach: 'codex', leads: 'codex', proposal: 'codex', caseStudy: 'codex', hookIdeas: 'codex'
} as const satisfies Record<string, Provider>
export type EditorAction = keyof typeof EDITOR_ACTIONS

/**
 * The editor an action starts on. One that was chosen before stays chosen, even signed out. When it has been
 * removed this is null: the user chooses again, and nothing is moved to another plan for them.
 */
export function actionEditorId(editors: Pick<Editor, 'id' | 'provider' | 'signedIn'>[], saved: string | undefined, prefer: Provider, fallback?: string | null): string | null {
  if (saved) return editors.some((e) => e.id === saved) ? saved : null
  const liked = editors.filter((e) => e.provider === prefer)
  return (editors.find((e) => e.id === fallback) ?? liked.find((e) => e.signedIn) ?? editors.find((e) => e.signedIn) ?? liked[0] ?? editors[0])?.id ?? null
}
