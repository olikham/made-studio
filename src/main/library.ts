/** Reusable work: project templates, saved components and the official HyperFrames registry. */
import { randomUUID } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import { shell } from 'electron'
import { z } from 'zod'
import type { LibraryComponent, Project, RegistryItem, Template } from '@shared/types'
import { dirs } from './env'
import { hf, snapshot } from './hyperframes'
import { isInside, mediaUrl, slugify, within, writeFileAtomic } from './paths'
import { extractJson } from './proc'
import { readParams, writeParams } from './parameters'

const meta = z.object({
  name: z.string().trim().min(1, 'Give it a name').max(80),
  category: z.string().trim().max(40).default(''),
  description: z.string().max(2000).default(''),
  tags: z.array(z.string().trim().min(1).max(30)).max(12).default([])
})

/** Never part of a template: per-project state, agent files, outputs and history. */
const SKIP_TOP = new Set(['renders', '.hyperframes', '.studio', 'node_modules', '.git', '.claude', '.agents'])
const SKIP_FILES = new Set(['CLAUDE.md', 'AGENTS.md', 'PROJECT_CONTEXT.md', 'studio/project.json', 'studio/NOTES.md', 'studio/QA.md', 'studio/BRIEF.md'])
const MEDIA = /^assets\/(video|images|audio|fonts|documents|other)\//
const BIG = 100 * 1024 * 1024

/** Pure: whether a project-relative path belongs in a template. */
export function templateKeeps(rel: string, size: number, includeMedia: boolean): boolean {
  const path = rel.replaceAll('\\', '/')
  if (!path || SKIP_TOP.has(path.split('/')[0]) || SKIP_FILES.has(path)) return false
  if (MEDIA.test(path)) return includeMedia && size <= BIG
  return true
}

/** Pure: project-relative asset paths a composition file refers to (vendored scripts excluded). */
export function referencedAssets(html: string): string[] {
  const found = new Set<string>()
  for (const match of html.matchAll(/(?:\.\.\/)*(assets\/[^"'()\s?#<>]+)/g)) {
    const path = decodeURIComponent(match[1])
    if (!path.startsWith('assets/vendor/') && !path.includes('..')) found.add(path)
  }
  return [...found].sort()
}

/** Pure: size and duration declared on the first composition root in a file. */
export function compositionMeta(html: string): { width: number | null; height: number | null; duration: number | null } {
  const root = /<[^>]*data-composition-id[^>]*>/.exec(html)?.[0] ?? ''
  const attr = (name: string) => { const v = new RegExp(`${name}="([\\d.]+)"`).exec(root)?.[1]; return v ? Number(v) : null }
  return { width: attr('data-width'), height: attr('data-height'), duration: attr('data-duration') }
}

function walk(root: string, rel = ''): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    const path = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) { if (!(rel === '' && SKIP_TOP.has(entry.name))) out.push(...walk(root, path)) }
    else if (entry.isFile()) out.push(path)
  }
  return out
}

const readJson = <T>(path: string): T | null => { try { return JSON.parse(readFileSync(path, 'utf8')) as T } catch { return null } }

/** Made Studio's own starter templates, one folder each: template.json, thumb.png and files/. */
export const bundledTemplates = () => join(import.meta.dirname, '..', '..', 'resources', 'templates')
/** Seeded templates sort after your own (the list is newest first). */
const SEEDED_AT = '2000-01-01T00:00:00.000Z'

export class Library {
  private catalog: RegistryItem[] | null = null

  // ---- Templates ----------------------------------------------------------------------------
  private templateDir(id: string) { return within(dirs.templates, z.string().uuid().parse(id)) }

  listTemplates(): Template[] {
    if (!existsSync(dirs.templates)) return []
    return readdirSync(dirs.templates).flatMap((id) => {
      const data = readJson<Partial<Template>>(join(dirs.templates, id, 'template.json'))
      if (!data?.id) return []
      const thumb = join(dirs.templates, id, 'thumb.png')
      // Templates saved before Phase 4 have no category, version or parameters.
      return [{ category: '', version: 1, lastUsedAt: null, requiredAssets: [], params: [], ...data, thumbUrl: existsSync(thumb) ? mediaUrl(thumb) : null } as Template]
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  /**
   * Copies the starter templates into the library once. A template already seeded is never copied
   * again, so one you removed stays removed and one you edited keeps your changes.
   */
  seedBundled(from = bundledTemplates()): string[] {
    if (!existsSync(from)) return []
    mkdirSync(dirs.templates, { recursive: true })
    const marker = join(dirs.templates, '.bundled.json')
    const seeded = new Set(readJson<string[]>(marker) ?? [])
    const added: string[] = []
    for (const slug of readdirSync(from)) {
      const meta = readJson<Pick<Template, 'id' | 'name' | 'description' | 'tags' | 'category' | 'platform' | 'width' | 'height' | 'fps' | 'duration' | 'source'>>(join(from, slug, 'template.json'))
      if (!meta?.id || !z.string().uuid().safeParse(meta.id).success || seeded.has(meta.id)) continue
      const dir = join(dirs.templates, meta.id)
      if (!existsSync(dir)) {
        const files = join(dir, 'files')
        try {
          cpSync(join(from, slug, 'files'), files, { recursive: true })
          if (existsSync(join(from, slug, 'thumb.png'))) copyFileSync(join(from, slug, 'thumb.png'), join(dir, 'thumb.png'))
          const list = walk(files)
          const template: Omit<Template, 'thumbUrl'> = {
            ...meta, files: list.length, size: list.reduce((s, f) => s + statSync(join(files, f)).size, 0), createdAt: SEEDED_AT,
            version: 1, lastUsedAt: null, requiredAssets: [], bundled: true,
            params: readParams(files).map((p) => ({ ...p, enabled: p.group !== 'Timing' }))
          }
          writeFileAtomic(join(dir, 'template.json'), JSON.stringify(template, null, 2))
        } catch (error) {
          rmSync(dir, { recursive: true, force: true })
          throw error
        }
      }
      seeded.add(meta.id)
      added.push(meta.id)
    }
    writeFileAtomic(marker, JSON.stringify([...seeded]))
    return added
  }

  getTemplate(id: string): Template {
    const found = this.listTemplates().find((t) => t.id === id)
    if (!found) throw new Error('That template no longer exists.')
    return found
  }

  async saveTemplate(project: Project, raw: { name: string; description: string; tags: string[]; includeMedia: boolean }): Promise<Template> {
    const input = meta.parse(raw)
    const id = randomUUID()
    const dir = join(dirs.templates, id)
    const files = join(dir, 'files')
    mkdirSync(files, { recursive: true })
    let count = 0
    let size = 0
    try {
      for (const rel of walk(project.dir)) {
        const bytes = statSync(join(project.dir, rel)).size
        if (!templateKeeps(rel, bytes, raw.includeMedia)) continue
        mkdirSync(dirname(join(files, rel)), { recursive: true })
        copyFileSync(join(project.dir, rel), join(files, rel))
        count++
        size += bytes
      }
      if (!existsSync(join(files, 'index.html'))) throw new Error('The project has no index.html to save.')
      const html = walk(files).filter((f) => f.endsWith('.html')).map((f) => readFileSync(join(files, f), 'utf8')).join('\n')
      const template: Omit<Template, 'thumbUrl'> = {
        id, ...input, width: project.width, height: project.height, fps: project.fps, duration: project.duration,
        platform: project.platform, files: count, size, createdAt: new Date().toISOString(), source: project.name,
        version: 1, lastUsedAt: null,
        requiredAssets: referencedAssets(html).filter((a) => !existsSync(join(files, a))),
        // Clip timing is easy to break by hand, so it starts switched off.
        params: readParams(files).map((p) => ({ ...p, enabled: p.group !== 'Timing' }))
      }
      writeFileAtomic(join(dir, 'template.json'), JSON.stringify(template, null, 2))
      // A poster frame helps pick templates at a glance. A failure here is not worth failing the save.
      try {
        const frame = await snapshot(project.dir, Math.max(0, project.duration * 0.4))
        copyFileSync(join(project.dir, frame), join(dir, 'thumb.png'))
        rmSync(dirname(join(project.dir, frame)), { recursive: true, force: true })
      } catch { /* no thumbnail */ }
      return this.getTemplate(id)
    } catch (error) {
      rmSync(dir, { recursive: true, force: true })
      throw error
    }
  }

  updateTemplate(id: string, patch: { name?: string; description?: string; tags?: string[]; category?: string; params?: { key: string; label: string; enabled: boolean }[] }): Template {
    const path = join(this.templateDir(id), 'template.json')
    const { thumbUrl: _thumb, ...current } = this.getTemplate(id)
    const { params, ...rest } = patch
    const changes = params ? z.array(z.object({ key: z.string().max(400), label: z.string().trim().min(1).max(80), enabled: z.boolean() })).max(400).parse(params) : null
    const nextParams = changes
      ? current.params.map((p) => { const c = changes.find((x) => x.key === p.key); return c ? { ...p, label: c.label, enabled: c.enabled } : p })
      : current.params
    const next = { ...current, ...meta.partial().parse(rest), params: nextParams, version: current.version + 1 }
    writeFileAtomic(path, JSON.stringify(next, null, 2))
    return this.getTemplate(id)
  }

  /** Detect the parameters again, for a template saved before parameters existed. */
  refreshTemplateParams(id: string): Template {
    const dir = this.templateDir(id)
    const { thumbUrl: _thumb, ...current } = this.getTemplate(id)
    const old = new Map(current.params.map((p) => [p.key, p]))
    const params = readParams(join(dir, 'files')).map((p) => ({ ...p, label: old.get(p.key)?.label ?? p.label, enabled: old.get(p.key)?.enabled ?? p.group !== 'Timing' }))
    writeFileAtomic(join(dir, 'template.json'), JSON.stringify({ ...current, params, version: current.version + 1 }, null, 2))
    return this.getTemplate(id)
  }

  async removeTemplate(id: string): Promise<void> {
    const dir = this.templateDir(id)
    if (existsSync(dir)) await shell.trashItem(dir)
  }

  /** Copy a template's files over a freshly created project, then write the chosen parameter values. */
  async applyTemplate(id: string, projectDir: string, values: Record<string, string> = {}): Promise<void> {
    const dir = this.templateDir(id)
    const files = join(dir, 'files')
    if (!existsSync(files)) throw new Error('That template has no files.')
    await cp(files, projectDir, { recursive: true, force: true })
    const template = this.getTemplate(id)
    const allowed = new Set(template.params.filter((p) => p.enabled).map((p) => p.key))
    const chosen = Object.fromEntries(Object.entries(values).filter(([k]) => allowed.has(k)))
    if (Object.keys(chosen).length) writeParams(projectDir, chosen)
    const { thumbUrl: _thumb, ...data } = template
    writeFileAtomic(join(dir, 'template.json'), JSON.stringify({ ...data, lastUsedAt: new Date().toISOString() }, null, 2))
  }

  // ---- Components ---------------------------------------------------------------------------
  private componentDir(id: string) { return within(dirs.components, z.string().uuid().parse(id)) }

  listComponents(): LibraryComponent[] {
    if (!existsSync(dirs.components)) return []
    return readdirSync(dirs.components)
      .flatMap((id) => readJson<LibraryComponent>(join(dirs.components, id, 'component.json')) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  /** Sub-compositions in a project that can be saved as components. */
  compositionFiles(project: Project): string[] {
    const root = join(project.dir, 'compositions')
    if (!existsSync(root)) return []
    return walk(project.dir, 'compositions').filter((f) => f.endsWith('.html')).sort()
  }

  saveComponent(project: Project, raw: { file: string; name: string; description: string; tags: string[] }): LibraryComponent {
    const input = meta.parse(raw)
    const file = raw.file.replaceAll('\\', '/')
    if (!/^compositions\/.+\.html$/.test(file)) throw new Error('Choose a composition file from the compositions folder.')
    const source = within(project.dir, file)
    const html = readFileSync(source, 'utf8')
    const id = randomUUID()
    const files = join(dirs.components, id, 'files')
    mkdirSync(files, { recursive: true })
    copyFileSync(source, join(files, basename(file)))
    const assets = referencedAssets(html).filter((a) => existsSync(join(project.dir, a)))
    for (const asset of assets) {
      mkdirSync(dirname(join(files, asset)), { recursive: true })
      copyFileSync(within(project.dir, asset), join(files, asset))
    }
    const component: LibraryComponent = {
      id, ...input, file: basename(file), assets, ...compositionMeta(html), createdAt: new Date().toISOString(), source: project.name
    }
    writeFileAtomic(join(dirs.components, id, 'component.json'), JSON.stringify(component, null, 2))
    return component
  }

  /** Copy a component into a project. Existing project files are never overwritten. */
  insertComponent(id: string, project: Project): { file: string; kept: string[] } {
    const component = this.listComponents().find((c) => c.id === id)
    if (!component) throw new Error('That component no longer exists.')
    const files = join(this.componentDir(id), 'files')
    const stem = slugify(component.name)
    let file = `compositions/${stem}.html`
    for (let n = 2; existsSync(join(project.dir, file)); n++) file = `compositions/${stem}-${n}.html`
    mkdirSync(join(project.dir, 'compositions'), { recursive: true })
    copyFileSync(join(files, component.file), within(project.dir, file))
    const kept: string[] = []
    for (const asset of component.assets) {
      const target = within(project.dir, asset)
      if (existsSync(target)) { kept.push(asset); continue }
      mkdirSync(dirname(target), { recursive: true })
      copyFileSync(join(files, asset), target)
    }
    return { file, kept }
  }

  async removeComponent(id: string): Promise<void> {
    const dir = this.componentDir(id)
    if (existsSync(dir)) await shell.trashItem(dir)
  }

  // ---- Official registry --------------------------------------------------------------------
  async registry(query: string): Promise<RegistryItem[]> {
    if (!this.catalog) {
      const result = await hf(['catalog', '--json'], { timeoutMs: 90_000 })
      let raw: Record<string, any>[] | null = null
      try { raw = JSON.parse(result.stdout.slice(result.stdout.indexOf('['))) } catch { /* reported below */ }
      if (!Array.isArray(raw)) throw new Error('The HyperFrames registry could not be listed.')
      this.catalog = raw.map((r) => ({
        name: String(r.name), type: r.type === 'component' ? 'component' : 'block', title: String(r.title ?? r.name),
        description: String(r.description ?? ''), tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
        width: r.dimensions?.width ?? null, height: r.dimensions?.height ?? null, duration: typeof r.duration === 'number' ? r.duration : null
      }))
    }
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return this.catalog.filter((item) => {
      const text = `${item.name} ${item.title} ${item.description} ${item.tags.join(' ')}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
  }

  async addFromRegistry(project: Project, name: string): Promise<{ files: string[]; snippet: string }> {
    const item = z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/, 'Not a registry item name').parse(name)
    const result = await hf(['add', item, `--dir=${project.dir}`, '--json', '--no-clipboard'], { cwd: project.dir, timeoutMs: 180_000 })
    const data = extractJson<{ ok: boolean; written?: string[]; snippet?: string; error?: { message: string } }>(result.stdout)
    if (!data?.ok) throw new Error(data?.error?.message?.slice(0, 300) ?? 'The registry item could not be installed. It needs an internet connection.')
    const files = (data.written ?? []).filter((f) => isInside(project.dir, f)).map((f) => relative(project.dir, f).split(sep).join('/'))
    return { files, snippet: data.snippet ?? '' }
  }
}
