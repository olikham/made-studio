/**
 * House skills: the user's own Claude Code skills (in ~/.claude/skills) that hold their taste for a
 * kind of video. Editors run with project settings only, so the chosen ones are copied into each
 * project before a run, for Claude (.claude/skills) and Codex (.agents/skills) alike.
 */
import { cpSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { HouseSkill } from '@shared/types'

export const skillsHome = () => join(homedir(), '.claude', 'skills')

const frontmatter = (text: string, key: string) =>
  new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(/^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, '\n'))?.[1] ?? '')?.[1]?.trim().replace(/^["']|["']$/g, '') ?? ''

/** Every skill in ~/.claude/skills. `video` marks skills written for HyperFrames, the engine these projects use. */
export function listSkills(): Omit<HouseSkill, 'on'>[] {
  const home = skillsHome()
  if (!existsSync(home)) return []
  return readdirSync(home, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'hyperframes' && existsSync(join(home, d.name, 'SKILL.md')))
    .map((d) => {
      const text = readFileSync(join(home, d.name, 'SKILL.md'), 'utf8')
      return { name: d.name, description: frontmatter(text, 'description').slice(0, 400), video: /hyperframes/i.test(text) }
    })
    .sort((a, b) => Number(b.video) - Number(a.video) || a.name.localeCompare(b.name))
}

/** The skills editors use: the user's choice, or, until they choose, every skill written for HyperFrames. */
export function houseSkills(chosen: string[] | null): HouseSkill[] {
  return listSkills().map((s) => ({ ...s, on: chosen ? chosen.includes(s.name) : s.video }))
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
  const active = houseSkills(chosen).filter((s) => s.on)
  for (const skill of active) {
    const source = join(skillsHome(), skill.name)
    const changed = newest(source)
    for (const base of ['.claude', '.agents']) {
      const target = join(dir, base, 'skills', skill.name)
      if (existsSync(join(target, 'SKILL.md')) && newest(target) >= changed) continue
      cpSync(source, target, { recursive: true, force: true, preserveTimestamps: true })
    }
  }
  return active
}
