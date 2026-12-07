/**
 * House skills: the user's own Claude Code skills (in ~/.claude/skills) that hold their taste for a
 * kind of video, and Made Studio's own skills (resources/skills). Editors run with project settings
 * only, so the chosen ones are copied into each project before a run, for Claude (.claude/skills) and
 * Codex (.agents/skills) alike.
 */
import { cpSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { HouseSkill } from '@shared/types'

export const skillsHome = () => join(homedir(), '.claude', 'skills')
/** Skills that ship with Made Studio (src/main or out/main, two folders up). */
export const bundledHome = () => join(import.meta.dirname, '..', '..', 'resources', 'skills')

const frontmatter = (text: string, key: string) =>
  new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(/^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, '\n'))?.[1] ?? '')?.[1]?.trim().replace(/^["']|["']$/g, '') ?? ''

/**
 * A skill that builds in Adobe tools (After Effects, Premiere), which this studio does not have. A skill
 * that only says it does *not* use them ("no After Effects") is fine.
 */
export function usesAdobe(text: string): boolean {
  // Clauses that refuse Adobe ("no After Effects or Premiere here") do not count.
  const rest = text.replace(/\b(no|not|without|never|instead of)\b[^.\n:;]*?\b(adobe|after effects|premiere)\b[^.\n;]*/gi, ' ')
  return /after effects|\bpremiere\b|\.aep\b|extendscript|aerender|afterfx/i.test(rest)
}

interface Source extends Omit<HouseSkill, 'on'> { dir: string }

function readFolder(home: string, bundled: boolean): Source[] {
  if (!existsSync(home)) return []
  return readdirSync(home, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'hyperframes' && existsSync(join(home, d.name, 'SKILL.md')))
    .map((d) => {
      const text = readFileSync(join(home, d.name, 'SKILL.md'), 'utf8')
      return { name: d.name, description: frontmatter(text, 'description').slice(0, 400), video: /hyperframes/i.test(text), adobe: usesAdobe(text), bundled, dir: join(home, d.name) }
    })
}

function sources(): Source[] {
  const own = readFolder(skillsHome(), false)
  // The user's own skill of the same name wins over a bundled one.
  const bundled = readFolder(bundledHome(), true).filter((b) => !own.some((o) => o.name === b.name))
  return [...own, ...bundled].sort((a, b) => Number(b.video) - Number(a.video) || a.name.localeCompare(b.name))
}

/** Every skill: yours and Made Studio's. `video` marks skills written for HyperFrames, the engine these projects use. */
export function listSkills(): Omit<HouseSkill, 'on'>[] {
  return sources().map(({ dir: _dir, ...skill }) => skill)
}

/**
 * Whether a skill is on. Until the user chooses, every HyperFrames skill that does not need Adobe tools
 * is on. Made Studio's own skills stay on unless switched off (saved as "-name"), so a new one reaches
 * people who chose before it shipped.
 */
export function skillOn(s: Omit<HouseSkill, 'on'>, chosen: string[] | null): boolean {
  if (!chosen) return s.video && !s.adobe
  if (chosen.includes(s.name)) return true
  return s.bundled && !chosen.includes(`-${s.name}`)
}

/** The skills editors use. */
export function houseSkills(chosen: string[] | null): HouseSkill[] {
  return listSkills().map((s) => ({ ...s, on: skillOn(s, chosen) }))
}

/** The newest modification time of any file in a folder, so a change to any reference file counts. */
function newest(dir: string): number {
  let latest = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    latest = Math.max(latest, entry.isDirectory() ? newest(path) : statSync(path).mtimeMs)
  }
  return latest
}

/** Copies the chosen skills into the project, refreshing a copy when the original has changed since. */
export function syncHouseSkills(dir: string, chosen: string[] | null): HouseSkill[] {
  const active = sources().filter((s) => skillOn(s, chosen))
  for (const skill of active) {
    const changed = newest(skill.dir)
    for (const base of ['.claude', '.agents']) {
      const target = join(dir, base, 'skills', skill.name)
      if (existsSync(join(target, 'SKILL.md')) && newest(target) >= changed) continue
      cpSync(skill.dir, target, { recursive: true, force: true, preserveTimestamps: true })
    }
  }
  return active.map(({ dir: _dir, ...s }) => ({ ...s, on: true }))
}
