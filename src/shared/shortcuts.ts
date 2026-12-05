/** Keyboard shortcuts: the actions, their default keys, and matching key presses against them. */

export type ShortcutScope = 'global' | 'editor'
export interface ShortcutDef { id: string; label: string; scope: ShortcutScope; keys: string }

export const SHORTCUTS = [
  { id: 'palette', label: 'Command menu', scope: 'global', keys: 'Ctrl+K' },
  { id: 'newProject', label: 'New video', scope: 'global', keys: 'Ctrl+N' },
  { id: 'home', label: 'Go to Home', scope: 'global', keys: 'Ctrl+1' },
  { id: 'projects', label: 'Go to Projects', scope: 'global', keys: 'Ctrl+2' },
  { id: 'editor', label: 'Go to the open editor', scope: 'global', keys: 'Ctrl+3' },
  { id: 'settings', label: 'Settings', scope: 'global', keys: 'Ctrl+,' },
  { id: 'graph', label: 'Open the graph', scope: 'global', keys: 'Ctrl+G' },
  { id: 'newTab', label: 'New tab', scope: 'global', keys: 'Ctrl+T' },
  { id: 'toggleNav', label: 'Show or hide the explorer', scope: 'global', keys: 'Ctrl+B' },
  { id: 'toggleLinked', label: 'Show or hide linked items', scope: 'global', keys: 'Ctrl+Shift+B' },
  { id: 'playPause', label: 'Play or pause', scope: 'editor', keys: 'Space' },
  { id: 'pause', label: 'Pause', scope: 'editor', keys: 'K' },
  { id: 'play', label: 'Play, then double the speed', scope: 'editor', keys: 'L' },
  { id: 'back10', label: 'Step back 10 frames', scope: 'editor', keys: 'J' },
  { id: 'prevFrame', label: 'Previous frame', scope: 'editor', keys: 'ArrowLeft' },
  { id: 'nextFrame', label: 'Next frame', scope: 'editor', keys: 'ArrowRight' },
  { id: 'back1s', label: 'Back one second', scope: 'editor', keys: 'Shift+ArrowLeft' },
  { id: 'fwd1s', label: 'Forward one second', scope: 'editor', keys: 'Shift+ArrowRight' },
  { id: 'start', label: 'Go to start', scope: 'editor', keys: 'Home' },
  { id: 'end', label: 'Go to end', scope: 'editor', keys: 'End' },
  { id: 'markIn', label: 'Set selection in', scope: 'editor', keys: 'I' },
  { id: 'markOut', label: 'Set selection out', scope: 'editor', keys: 'O' },
  { id: 'clearRange', label: 'Clear selection', scope: 'editor', keys: 'X' },
  { id: 'marker', label: 'Add marker', scope: 'editor', keys: 'M' },
  { id: 'fullscreen', label: 'Fullscreen preview', scope: 'editor', keys: 'F' },
  { id: 'render', label: 'Render', scope: 'editor', keys: 'Ctrl+R' },
  { id: 'toggleLeft', label: 'Toggle assets panel', scope: 'editor', keys: 'Ctrl+Alt+[' },
  { id: 'toggleRight', label: 'Toggle agent panel', scope: 'editor', keys: 'Ctrl+Alt+]' },
  { id: 'toggleBottom', label: 'Toggle timeline', scope: 'editor', keys: 'Ctrl+Alt+J' }
] as const satisfies readonly ShortcutDef[]
export type ShortcutId = (typeof SHORTCUTS)[number]['id']

/** Keys that are never assignable: they belong to text editing, dialogs or the system. */
const RESERVED = new Set(['Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+A', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z', 'Escape', 'Tab', 'Shift+Tab', 'Enter', 'Ctrl+Enter', 'Alt+F4', 'Ctrl+W', 'Ctrl+Shift+I', 'F12'])
const NAMES: Record<string, string> = { ' ': 'Space', Spacebar: 'Space', Esc: 'Escape', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown' }

/** The canonical name of a key press, such as `Ctrl+Shift+K`, or null for a lone modifier. */
export function comboOf(e: { key: string; ctrlKey: boolean; metaKey?: boolean; altKey: boolean; shiftKey: boolean; code?: string }): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'OS', 'AltGraph'].includes(e.key)) return null
  let key = NAMES[e.key] ?? e.key
  // With Shift held, symbol keys report the shifted character; use the physical digit or letter instead.
  if (e.code && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3)
  else if (e.code && /^Digit\d$/.test(e.code)) key = e.code.slice(5)
  if (key.length === 1) key = key.toUpperCase()
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+')
}

export function resolveShortcuts(overrides: Record<string, string>): Record<ShortcutId, string> {
  return Object.fromEntries(SHORTCUTS.map((s) => [s.id, overrides[s.id] ?? s.keys])) as Record<ShortcutId, string>
}

/** Why this key cannot be used for this action, or null. Global keys need Ctrl or Alt so they never fire while typing. */
export function shortcutProblem(id: ShortcutId, combo: string, current: Record<ShortcutId, string>): string | null {
  if (RESERVED.has(combo)) return `${combo} is reserved for editing text and dialogs.`
  const def = SHORTCUTS.find((s) => s.id === id)!
  if (def.scope === 'global' && !/^(Ctrl|Alt)\+/.test(combo)) return 'Shortcuts that work everywhere need Ctrl or Alt.'
  const clash = SHORTCUTS.find((s) => s.id !== id && current[s.id] === combo && (s.scope === def.scope || s.scope === 'global' || def.scope === 'global'))
  return clash ? `Already used for “${clash.label}”.` : null
}

/** How a combo is shown in tooltips and lists. */
export const keyLabel = (combo: string) => combo.replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ArrowUp', '↑').replace('ArrowDown', '↓').replaceAll('+', ' ')
