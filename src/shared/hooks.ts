/**
 * Hook variants for testing (W3). Pure: which part of the video is the hook, the scoped brief the
 * editor gets for each idea, and the names the variants keep in the project's history and deliveries.
 */
import type { Scene } from './types'

export const HOOK_NAMES = ['hook-a', 'hook-b', 'hook-c'] as const
export type HookName = (typeof HOOK_NAMES)[number]
export const MAX_HOOKS = HOOK_NAMES.length
/** The longest opening treated as the hook when the first scene runs on. */
export const HOOK_MAX_SECONDS = 6
export const HOOK_DEFAULT_SECONDS = 3

export const hookLabel = (name: string) => `Hook ${name.replace(/^hook-/, '').toUpperCase()}`
export const isHookName = (name: string): name is HookName => (HOOK_NAMES as readonly string[]).includes(name)

export interface HookRange { start: number; end: number; scene: string }
export interface HookVariant { name: HookName; label: string; idea: string; sha: string; status: string; createdAt: string }
export interface HookState { running: boolean; done: number; total: number; range: HookRange | null; variants: HookVariant[]; error: string }

/** The opening the editor may rewrite: the first scene when it is short enough, else the first three seconds. */
export function hookRange(scenes: Pick<Scene, 'start' | 'end' | 'title'>[], duration: number): HookRange {
  const first = [...scenes].filter((s) => s.end > s.start).sort((a, b) => a.start - b.start)[0]
  const round = (n: number) => Math.round(n * 100) / 100
  if (first && first.start <= 0.05 && first.end <= HOOK_MAX_SECONDS) return { start: 0, end: round(Math.min(first.end, duration)), scene: first.title }
  return { start: 0, end: round(Math.min(HOOK_DEFAULT_SECONDS, duration)), scene: '' }
}

/** The brief for one variant: only the opening changes. */
export function hookInstruction(idea: string, range: HookRange, name: HookName): string {
  const at = `${range.start.toFixed(1)}–${range.end.toFixed(1)}s`
  return [
    `${hookLabel(name)} for an A/B test: rewrite only the opening hook (${at}${range.scene ? `, scene 1 “${range.scene}”` : ''}) to this idea:`,
    idea.trim(),
    '',
    `Rules for a hook variant:`,
    `- Change only what is on screen and heard between ${range.start.toFixed(1)}s and ${range.end.toFixed(1)}s. Everything after ${range.end.toFixed(1)}s stays exactly as it is: same scenes, timing, text, audio and files.`,
    `- Keep the total duration and the hand-off into the next scene seamless (positions, colours and motion match across the cut).`,
    `- Make it land before 1.0s: movement and a clear message in the first second, no slow fade-in, no logo first.`,
    `- Keep the brand (fonts, colours) and keep text inside the platform safe zone.`,
    `Check the opening frames in a snapshot before you finish.`
  ].join('\n')
}

/** Ideas typed by the user: trimmed, non-empty, at most three. */
export const cleanIdeas = (ideas: string[]) => ideas.map((i) => i.trim().slice(0, 600)).filter(Boolean).slice(0, MAX_HOOKS)
