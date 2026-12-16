/**
 * The studio as a graph: clients, brands, projects, assets, tags, editors and invoices, and the links
 * between them. The explorer, the graph view, the linked panel and the status bar all read it.
 */
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { Client, Invoice } from '@shared/business'
import type { AgentSession, Asset, Project, ProjectStatus } from '@shared/types'
import { api, useApp, useBusiness, type Page, type Ref } from './lib'

export const NODE_KINDS = ['client', 'brand', 'project', 'asset', 'tag', 'editor', 'invoice'] as const
export type NodeKind = (typeof NODE_KINDS)[number]
export const KIND_LABEL: Record<NodeKind, string> = {
  client: 'Clients', brand: 'Brand kits', project: 'Projects', asset: 'Assets', tag: 'Tags', editor: 'Editors', invoice: 'Invoices'
}
export const KIND_SINGULAR: Record<NodeKind, string> = {
  client: 'Client', brand: 'Brand kit', project: 'Project', asset: 'Asset', tag: 'Tag', editor: 'Editor', invoice: 'Invoice'
}

export interface GNode {
  /** `${kind}:${record id}` */
  id: string
  kind: NodeKind
  ref: string
  label: string
  detail: string
  status?: ProjectStatus
}
export interface GLink { source: string; target: string }
export interface StudioGraph {
  nodes: GNode[]
  links: GLink[]
  byId: Map<string, GNode>
  neighbours: Map<string, Set<string>>
  clients: Client[]
  ready: boolean
}

type Session = Omit<AgentSession, 'events'>
interface Sources {
  clients: Client[] | null
  invoices: Invoice[] | null
  assets: Asset[] | null
  sessions: Session[]
  load(): Promise<void>
}

/** Failures here only thin out the graph; the pages that own the data report their own errors. */
const quiet = async <T,>(work: () => Promise<T>, fallback: T) => { try { return await work() } catch { return fallback } }

export const useSources = create<Sources>((set) => ({
  clients: null, invoices: null, assets: null, sessions: [],
  async load() {
    const [clients, invoices, assets, dashboard] = await Promise.all([
      quiet(() => api('records.list', { kind: 'clients' }) as Promise<Client[]>, []),
      quiet(() => api('records.list', { kind: 'invoices' }) as Promise<Invoice[]>, []),
      quiet(() => api('assets.list', { projectId: null }), []),
      quiet(() => api('dashboard.get'), null)
    ])
    set({ clients, invoices, assets, sessions: dashboard?.sessions ?? [] })
  }
}))

let watching = 0
/** Keep the sources fresh while anything that shows the graph is mounted. */
function useWatchSources() {
  const projects = useApp((s) => s.projects)
  useEffect(() => {
    watching++
    const reload = () => void useSources.getState().load()
    if (watching === 1) reload()
    window.addEventListener('studio:records', reload)
    return () => { watching--; window.removeEventListener('studio:records', reload) }
  }, [])
  // Projects change when assets are imported or projects are created, renamed or removed.
  useEffect(() => { if (useSources.getState().clients) void useSources.getState().load() }, [projects])
}

const key = (kind: NodeKind, ref: string) => `${kind}:${ref}`
const same = (a: string, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase()

export function buildGraph(projects: Project[], clients: Client[], invoices: Invoice[], assets: Asset[], editors: { id: string; name: string; provider: string }[], sessions: Session[]): Omit<StudioGraph, 'ready' | 'clients'> {
  const nodes: GNode[] = []
  const links: GLink[] = []
  const byId = new Map<string, GNode>()
  const add = (n: GNode) => { if (!byId.has(n.id)) { byId.set(n.id, n); nodes.push(n) } return n.id }
  const link = (a: string, b: string) => { if (a !== b && byId.has(a) && byId.has(b)) links.push({ source: a, target: b }) }

  for (const c of clients) {
    const id = add({ id: key('client', c.id), kind: 'client', ref: c.id, label: c.name, detail: c.company || 'Client' })
    c.brands.forEach((b, i) => {
      const brand = add({ id: key('brand', `${c.id}/${i}`), kind: 'brand', ref: c.id, label: b.name || `${c.name} brand`, detail: `Brand kit · ${c.name}` })
      link(id, brand)
    })
  }
  for (const p of projects) {
    if (p.status === 'archived') continue
    const id = add({ id: key('project', p.id), kind: 'project', ref: p.id, label: p.name, detail: p.type || 'Project', status: p.status })
    const client = clients.find((c) => c.id === p.clientId) ?? clients.find((c) => same(c.name, p.client) || same(c.company, p.client))
    if (client) {
      const i = client.brands.findIndex((b) => same(b.name, p.brand))
      if (i >= 0) link(id, key('brand', `${client.id}/${i}`))
      link(id, key('client', client.id))
    }
  }
  for (const a of assets) {
    if (!byId.has(key('project', a.projectId))) continue
    const id = add({ id: key('asset', a.id), kind: 'asset', ref: a.id, label: a.name, detail: a.kind })
    link(id, key('project', a.projectId))
    for (const t of a.tags) {
      const tag = add({ id: key('tag', t.toLowerCase()), kind: 'tag', ref: t, label: `#${t}`, detail: 'Tag' })
      link(id, tag)
    }
  }
  for (const e of editors) add({ id: key('editor', e.id), kind: 'editor', ref: e.id, label: e.name, detail: e.provider === 'claude' ? 'Claude account' : 'ChatGPT account' })
  const worked = new Set<string>()
  for (const s of sessions) {
    if (!s.editorId || worked.has(`${s.editorId}/${s.projectId}`)) continue
    worked.add(`${s.editorId}/${s.projectId}`)
    link(key('editor', s.editorId), key('project', s.projectId))
  }
  for (const inv of invoices) {
    if (inv.status === 'void') continue
    const id = add({ id: key('invoice', inv.id), kind: 'invoice', ref: inv.id, label: inv.number, detail: 'Invoice' })
    if (inv.projectId) link(id, key('project', inv.projectId))
    if (inv.clientId && !byId.has(key('project', inv.projectId))) link(id, key('client', inv.clientId))
  }

  const neighbours = new Map<string, Set<string>>(nodes.map((n) => [n.id, new Set<string>()]))
  for (const l of links) { neighbours.get(l.source)!.add(l.target); neighbours.get(l.target)!.add(l.source) }
  return { nodes, links, byId, neighbours }
}

/** The kinds shown: clients, their brand kits and invoices belong to the business side. */
export const kindsFor = (business: boolean): readonly NodeKind[] => (business ? NODE_KINDS : NODE_KINDS.filter((k) => k !== 'client' && k !== 'brand' && k !== 'invoice'))

export function useStudioGraph(): StudioGraph {
  useWatchSources()
  const projects = useApp((s) => s.projects)
  const editors = useApp((s) => s.editors)
  const business = useBusiness()
  const { clients, invoices, assets, sessions } = useSources()
  return useMemo(() => ({
    ...buildGraph(projects, (business && clients) || [], (business && invoices) || [], assets ?? [], editors ?? [], sessions),
    clients: (business && clients) || [],
    ready: clients !== null
  }), [projects, clients, invoices, assets, editors, sessions, business])
}

/** Nodes within `depth` links of a node, including it. */
export function around(graph: Pick<StudioGraph, 'neighbours'>, id: string, depth: number): Set<string> {
  const seen = new Set([id])
  let edge = [id]
  for (let d = 0; d < depth; d++) {
    const next: string[] = []
    for (const n of edge) for (const m of graph.neighbours.get(n) ?? []) if (!seen.has(m)) { seen.add(m); next.push(m) }
    edge = next
  }
  return seen
}

export const refOf = (n: GNode): Ref => ({ kind: n.kind, id: n.id })

/** Open the page that owns a node. */
export function openNode(n: GNode) {
  const app = useApp.getState()
  app.select(refOf(n))
  const go = (page: Page, projectId?: string) => app.go(page, projectId)
  switch (n.kind) {
    case 'project': return go('workspace', n.ref)
    case 'client': case 'brand': useApp.setState({ focus: n.ref }); return go('clients')
    case 'invoice': return go('finances')
    case 'editor': return go('editors')
    case 'asset': case 'tag': return go('assets')
  }
}
