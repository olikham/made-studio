/** Phase 3 records in SQLite, plus the finance, analysis and reminder views built from them. */
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import {
  RECORDS, analyse, financeSummary, goalFor, invoiceStates, prospectKeys, prospectsFromCsv, prospectsToCsv, reminders,
  type Analysis, type FinanceSummary, type PortfolioPiece, type RecordKind, type RecordTypes, type Reminder
} from '@shared/business'
import type { Database } from './db'
import { dirs } from './env'
import { snapshot } from './hyperframes'
import type { Library } from './library'
import { mediaUrl } from './paths'
import type { Projects } from './projects'
import type { SettingsStore } from './settings'

interface Row { kind: RecordKind; id: string; data: string; createdAt: string; updatedAt: string }
const today = () => new Date().toISOString().slice(0, 10)
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const VIDEO = ['.mp4', '.mov', '.webm', '.m4v']
const IMAGE = ['.png', '.jpg', '.jpeg', '.webp']

export class Business {
  constructor(private db: Database, private projects: Projects, private settings: SettingsStore, private library: Library) {}

  private decorate<K extends RecordKind>(kind: K, row: Row): RecordTypes[K] {
    const record = { ...RECORDS[kind].parse(JSON.parse(row.data)), id: row.id, createdAt: row.createdAt, updatedAt: row.updatedAt }
    if (kind !== 'portfolio') return record as RecordTypes[K]
    const p = record as unknown as PortfolioPiece
    const url = (path: string) => (path && existsSync(path) ? mediaUrl(path) : null)
    return { ...p, thumbUrl: url(p.thumbnail), previewUrl: url(p.preview) } as RecordTypes[K]
  }

  list<K extends RecordKind>(kind: K): RecordTypes[K][] {
    return this.db.all<Row>('SELECT * FROM records WHERE kind = ? ORDER BY updatedAt DESC', kind).flatMap((row) => {
      // A record that no longer fits its schema is skipped rather than breaking the page.
      try { return [this.decorate(kind, row)] } catch { return [] }
    })
  }

  get<K extends RecordKind>(kind: K, id: string): RecordTypes[K] {
    const row = this.db.get<Row>('SELECT * FROM records WHERE kind = ? AND id = ?', kind, id)
    if (!row) throw new Error('That record no longer exists.')
    return this.decorate(kind, row)
  }

  save<K extends RecordKind>(kind: K, id: string | null, input: unknown): RecordTypes[K] {
    const data = RECORDS[kind].parse(input) as Record<string, unknown>
    const now = new Date().toISOString()
    const clientId = String(data.clientId ?? '')
    const projectId = String(data.projectId ?? '')
    if (id) {
      if (!this.db.get('SELECT 1 FROM records WHERE kind = ? AND id = ?', kind, id)) throw new Error('That record no longer exists.')
      this.db.run('UPDATE records SET data = ?, clientId = ?, projectId = ?, updatedAt = ? WHERE kind = ? AND id = ?', JSON.stringify(data), clientId, projectId, now, kind, id)
      return this.get(kind, id)
    }
    const fresh = randomUUID()
    this.db.run('INSERT INTO records(kind, id, data, clientId, projectId, createdAt, updatedAt) VALUES(?,?,?,?,?,?,?)', kind, fresh, JSON.stringify(data), clientId, projectId, now, now)
    return this.get(kind, fresh)
  }

  remove(kind: RecordKind, id: string): void {
    this.db.run('DELETE FROM records WHERE kind = ? AND id = ?', kind, id)
    if (kind === 'portfolio') rmSync(join(dirs.portfolio, id), { recursive: true, force: true })
    // Payments point at invoices; an invoice that is gone leaves the payment as plain money received.
    if (kind === 'invoices') {
      for (const p of this.list('payments').filter((x) => x.invoiceId === id)) this.save('payments', p.id, { ...p, invoiceId: '' })
    }
  }

  // ------------------------------------------------------------ portfolio

  /** A portfolio piece from a finished project: its latest completed render and a poster frame. */
  async fromProject(projectId: string, renders: { projectId: string; status: string; output: string; finishedAt: string | null }[]): Promise<PortfolioPiece> {
    const project = this.projects.get(projectId)
    const render = renders.filter((r) => r.projectId === projectId && r.status === 'completed' && existsSync(r.output))
      .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0]
    const client = project.clientId ? this.list('clients').find((c) => c.id === project.clientId) : undefined
    const piece = this.save('portfolio', null, {
      projectId, title: project.name, style: project.type, industry: '', duration: project.duration,
      aspect: aspect(project.width, project.height), preview: render?.output ?? '', description: project.description,
      targetClient: client?.company || '', kind: project.client || project.clientId ? 'client' : 'spec',
      permission: project.client || project.clientId ? 'not-asked' : 'not-needed', publication: 'draft'
    })
    const folder = join(dirs.portfolio, piece.id)
    mkdirSync(folder, { recursive: true })
    const thumb = join(folder, 'thumb.png')
    try {
      const frame = await snapshot(project.dir, Math.max(0, project.duration * 0.4))
      copyFileSync(join(project.dir, frame), thumb)
      rmSync(dirname(join(project.dir, frame)), { recursive: true, force: true })
    } catch { /* a piece without a poster is still useful */ }
    return existsSync(thumb) ? this.save('portfolio', piece.id, { ...piece, thumbnail: thumb }) : piece
  }

  /** Copy a chosen thumbnail or preview file into the piece's own folder, so it survives the original moving. */
  attach(id: string, field: 'thumbnail' | 'preview', source: string): PortfolioPiece {
    const piece = this.get('portfolio', id)
    const ext = extname(source).toLowerCase()
    if (!(field === 'thumbnail' ? IMAGE : VIDEO).includes(ext)) throw new Error(field === 'thumbnail' ? 'Choose a PNG, JPEG or WebP image.' : 'Choose an MP4, MOV or WebM video.')
    if (field === 'preview' && statSync(source).size > 4e9) throw new Error('That video is over 4 GB.')
    const folder = join(dirs.portfolio, id)
    mkdirSync(folder, { recursive: true })
    const target = join(folder, `${field}${ext}`)
    copyFileSync(source, target)
    return this.save('portfolio', id, { ...piece, [field]: target })
  }

  // ------------------------------------------------------------ views

  finance(month: string, durations: { projectId: string; agentMs: number; renderMs: number }[]): FinanceSummary {
    return financeSummary({
      month, today: today(),
      projects: this.projects.list(), clients: this.list('clients'),
      invoices: this.list('invoices'), payments: this.list('payments'), expenses: this.list('expenses'), time: this.list('time'),
      durations, goal: goalFor(month, this.settings.get())
    })
  }

  analysis(): Analysis {
    return analyse({
      opportunities: this.list('opportunities'), portfolio: this.list('portfolio'),
      templates: this.library.listTemplates().map((t) => ({ name: t.name, tags: t.tags, description: t.description })),
      rates: this.settings.get().rates
    })
  }

  reminders(days = 7): Reminder[] {
    const now = today()
    return reminders({
      today: now, horizon: addDays(now, days), projects: this.projects.list(),
      states: invoiceStates(this.list('invoices'), this.list('payments'), now),
      opportunities: this.list('opportunities'), prospects: this.list('prospects'), clients: this.list('clients')
    })
  }

  // ------------------------------------------------------------ outreach CSV

  /** Adds new prospects only. Existing ones are never overwritten: a match is reported and skipped. */
  importProspects(csv: string): { added: number; duplicates: number; skipped: number; unmapped: string[] } {
    const parsed = prospectsFromCsv(csv)
    const known = new Set(this.list('prospects').flatMap(prospectKeys))
    let added = 0
    let duplicates = 0
    for (const row of parsed.rows) {
      const keys = prospectKeys(row)
      if (keys.some((k) => known.has(k))) { duplicates++; continue }
      for (const k of keys) known.add(k)
      this.save('prospects', null, row)
      added++
    }
    return { added, duplicates, skipped: parsed.skipped, unmapped: parsed.unmapped }
  }

  exportProspects(): string { return prospectsToCsv(this.list('prospects')) }
}

export function aspect(w: number, h: number): string {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  const g = gcd(w, h) || 1
  const known: Record<string, string> = { '9:16': '9:16', '16:9': '16:9', '1:1': '1:1', '4:5': '4:5', '4:3': '4:3' }
  return known[`${w / g}:${h / g}`] ?? `${w}×${h}`
}
