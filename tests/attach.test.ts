import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { AgentRequest } from '@shared/types'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-attach-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))

const { Database } = await import('../src/main/db')
const { SettingsStore } = await import('../src/main/settings')
const { Assets } = await import('../src/main/assets')
const { agentRequest, composePrompt } = await import('../src/main/agents/runner')
const { MAX_ATTACHMENTS, addAttachment, addFolder } = await import('../src/shared/attachments')

const base = mkdtempSync(join(tmpdir(), 'msattach-'))
afterAll(() => { for (const dir of [sandbox, base]) try { rmSync(dir, { recursive: true, force: true }) } catch { /* still open on Windows */ } })

const id = '00000000-0000-4000-8000-000000000000'
const setup = (name: string) => {
  const dir = join(base, name, 'project')
  mkdirSync(dir, { recursive: true })
  const db = new Database(join(base, name, 'db.sqlite'))
  db.run('PRAGMA foreign_keys = OFF')
  const project = { id, dir }
  const projects = { require: () => project, get: () => project, touch: () => {}, writeManifest: () => {} }
  return { dir, assets: new Assets(db, projects as never, new SettingsStore(db)) }
}
const folder = (name: string, files: Record<string, string>) => {
  const root = join(base, 'incoming', name)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

describe('attaching a folder', () => {
  it('reports every file in it, with where each one sat in the folder', async () => {
    const { dir, assets } = setup('whole')
    const letters = folder('Letters', { 'positions.json': '{}', 'aligned/a.txt': 'one', 'cropped/a.txt': 'two', 'notes.xyz': 'no' })
    const { added, skipped, sources } = await assets.import(id, [letters])
    expect(added).toBe(3)
    expect(skipped).toEqual(['notes.xyz: unsupported file type'])
    expect(sources).toHaveLength(1)
    expect(sources[0].folder).toBe('Letters')
    expect(sources[0].files.map((f) => f.from).sort()).toEqual(['aligned/a.txt', 'cropped/a.txt', 'positions.json'])
    expect(new Set(sources[0].files.map((f) => f.relPath)).size).toBe(3)
    for (const f of sources[0].files) expect(existsSync(join(dir, f.relPath))).toBe(true)
  })
  it('names every file even when two are identical and share one copy', async () => {
    const { assets } = setup('twins')
    const { added, sources } = await assets.import(id, [folder('Twins', { '08_l.txt': 'l', '09_l.txt': 'l' })])
    expect(added).toBe(1)
    expect(sources[0].files.map((f) => f.from)).toEqual(['08_l.txt', '09_l.txt'])
    expect(sources[0].files[0].relPath).toBe(sources[0].files[1].relPath)
  })
  it('still reports files the project already has', async () => {
    const { assets } = setup('again')
    const root = folder('Again', { 'a.txt': 'same' })
    const first = await assets.import(id, [root])
    const second = await assets.import(id, [root, join(root, 'a.txt')])
    expect(second.added).toBe(0)
    expect(second.sources[0].files).toEqual(first.sources[0].files)
    expect(second.sources[1]).toMatchObject({ folder: null, files: first.sources[0].files })
  })
})

describe('what the editor is told', () => {
  const req: AgentRequest = { projectId: id, agent: 'claude', editorId: null, model: '', effort: '', role: 'editor', text: 'Animate the letters', time: null, range: null, attachments: [], resume: false }
  const files = Array.from({ length: 13 }, (_, i) => ({ relPath: `assets/images/${i}-2.png`, from: `cropped/${i}.png` }))
  it('lists every file of an attached folder', () => {
    const prompt = composePrompt({ ...req, folders: [{ name: 'Letters', files }] }, null)
    expect(prompt).toContain('“Letters” (13 files')
    for (const f of files) expect(prompt).toContain(`  - ${f.relPath} (${f.from})`)
  })
  it('accepts requests with folders and those from before folders', () => {
    expect(agentRequest.parse(req).folders).toEqual([])
    expect(agentRequest.parse({ ...req, folders: [{ name: 'Letters', files }] }).folders).toHaveLength(1)
  })
  it('accepts more than eight files', () => {
    expect(agentRequest.safeParse({ ...req, attachments: files.map((f) => f.relPath) }).success).toBe(true)
  })
})

describe('the prompt box', () => {
  const file = (n: number) => ({ relPath: `assets/images/${n}.png`, url: null })
  it('keeps all thirteen letters', () => {
    const list = Array.from({ length: 13 }, (_, i) => file(i)).reduce(addAttachment, [] as ReturnType<typeof file>[])
    expect(list).toHaveLength(13)
    expect(addAttachment(list, file(0))).toBe(list)
  })
  it('never drops an earlier file to make room', () => {
    const full = Array.from({ length: MAX_ATTACHMENTS }, (_, i) => file(i))
    expect(addAttachment(full, file(999))).toBe(full)
  })
  it('replaces a folder attached twice, and keeps two that share a name', () => {
    const a = { name: 'Images', files: [{ relPath: 'assets/images/a.png', from: 'a.png' }] }
    const more = { name: 'Images', files: [...a.files, { relPath: 'assets/images/b.png', from: 'b.png' }] }
    const other = { name: 'Images', files: [{ relPath: 'assets/images/c.png', from: 'c.png' }] }
    expect(addFolder([a], more)).toEqual([more])
    expect(addFolder([a], other)).toEqual([a, other])
  })
})
