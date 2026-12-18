/** The Library's first two walls: the animations you taught, and templates to start a video from. */
import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { Check, Ellipsis, LayoutTemplate, ListFilter, Pencil, Plus, Trash2, Video } from 'lucide-react'
import type { Template, TemplateParam } from '@shared/types'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Cover, Dialog, Empty, Field, Input, Menu, Quiet, Textarea } from '../ui'
import { parseTags, SaveTemplateDialog } from './library-dialogs'
import { DOTS, LibraryPage, OVER, TILE, TILES } from './library-page'
import { Parts } from './parts'

function TemplateGrid({ query }: { query: string }) {
  const [list, setList] = useState<Template[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<Template | null>(null)
  const [category, setCategory] = useState('')
  const load = useCallback(async () => setList((await attempt(() => api('templates.list'), 'Could not list templates')) ?? []), [])
  useEffect(() => { void load() }, [load])
  const categories = [...new Set((list ?? []).map((t) => t.category).filter(Boolean))].sort()
  const shown = (list ?? []).filter((t) => (!category || t.category === category) && `${t.name} ${t.description} ${t.tags.join(' ')} ${t.source} ${t.category}`.toLowerCase().includes(query.trim().toLowerCase()))
  const start = (t: Template) => useApp.setState({ templateChoice: t.id, newProject: true })
  const plain = !query.trim() && !category
  return (
    <>
      {list && !list.length ? <Empty big icon={LayoutTemplate} title="No templates yet" action={<Button variant="primary" size="lg" icon={Plus} onClick={() => setSaving(true)}>Save a project as template</Button>} /> : (
        <div className="flex flex-col gap-5 p-5">
          <div className="flex h-7 items-center justify-end">
            {categories.length > 0 && <Menu trigger={<button type="button" aria-label="Category" title="Category" className={cx('inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium hover:bg-hover hover:text-fg', category ? 'text-accent' : 'text-fg-3')}><ListFilter size={15} />{category}</button>}
              items={['', ...categories].map((c) => ({ label: c || 'All', icon: category === c ? Check : undefined, onSelect: () => setCategory(c) }))} />}
          </div>
          <ul className={TILES} data-testid="template-grid" aria-label="Templates">
            {list === null ? Array.from({ length: 4 }, (_, i) => <li key={i} className="skeleton aspect-video rounded-2xl" />) : shown.map((t, i) => (
              <li key={t.id} data-template={t.name} data-starter={t.bundled || undefined} className="rise-in group/tile relative min-w-0" style={{ '--i': Math.min(i, 12) } as CSSProperties}>
                <button type="button" onClick={() => start(t)} aria-label={`New video from ${t.name}`} title={[t.description, `${t.width}×${t.height}`, `${t.duration}s`].filter(Boolean).join(' · ')} className={TILE}>
                  {t.thumbUrl ? <>
                    {/* Tall and square templates sit whole on a soft copy of themselves. */}
                    <img src={t.thumbUrl} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover opacity-55 blur-2xl" />
                    <img src={t.thumbUrl} alt="" className="absolute inset-0 size-full object-contain transition-transform duration-700 ease-out-strong group-hover/tile:scale-[1.03]" />
                  </> : <Cover name={t.name} className="absolute inset-0 size-full"><span className="font-display text-6xl leading-none">{t.name.slice(0, 1)}</span></Cover>}
                  <span aria-hidden className="absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/35%)] opacity-0 transition-opacity duration-150 group-hover/tile:opacity-100"><span className="flex size-12 items-center justify-center rounded-full bg-accent text-on-accent shadow-[0_0_40px_-4px_var(--accent)]"><Plus size={22} strokeWidth={2.25} /></span></span>
                </button>
                <span className={OVER}><Menu trigger={<button type="button" aria-label={`${t.name} actions`} className={DOTS}><Ellipsis size={15} /></button>}
                  items={[
                    { label: 'New video', icon: Video, onSelect: () => start(t) },
                    { label: 'Edit details', icon: Pencil, onSelect: () => setEditing(t) },
                    'separator',
                    { label: 'Move to Recycle Bin', icon: Trash2, danger: true, onSelect: () => { if (confirm(`Move the template “${t.name}” to the Recycle Bin? Projects made from it are not affected.`)) void attempt(() => api('templates.remove', { id: t.id }), 'Not removed').then(load) } }
                  ]} /></span>
                <span aria-hidden data-own className="mt-2.5 block truncate text-[13px] font-medium text-fg-2">{t.name}</span>
              </li>
            ))}
            {list && plain && <li className="min-w-0"><button type="button" aria-label="Save a project as template" title="Save a project as template" onClick={() => setSaving(true)} className="flex aspect-video w-full items-center justify-center rounded-2xl border border-dashed border-line-strong text-fg-3 outline-offset-4 transition-colors duration-150 hover:border-accent hover:text-accent"><Plus size={24} strokeWidth={1.5} /></button></li>}
          </ul>
          {list && !plain && !shown.length && <p className="py-10 text-center text-xs text-fg-3">Nothing here</p>}
        </div>
      )}
      <SaveTemplateDialog open={saving} onClose={() => setSaving(false)} onSaved={load} />
      <EditTemplate template={editing} onClose={() => setEditing(null)} onSaved={load} />
    </>
  )
}

function EditTemplate({ template, onClose, onSaved }: { template: Template | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('')
  const [category, setCategory] = useState('')
  const [params, setParams] = useState<TemplateParam[]>([])
  const [detecting, setDetecting] = useState(false)
  const fill = (t: Template) => { setName(t.name); setDescription(t.description); setTags(t.tags.join(', ')); setCategory(t.category); setParams(t.params) }
  useEffect(() => { if (template) fill(template) }, [template])
  const detect = async () => {
    setDetecting(true)
    const next = await attempt(() => api('templates.refreshParams', { id: template!.id }), 'Could not read the template')
    setDetecting(false)
    if (next) { setParams(next.params); onSaved() }
  }
  const patch = (key: string, change: Partial<TemplateParam>) => setParams((list) => list.map((p) => p.key === key ? { ...p, ...change } : p))
  return (
    <Dialog open={!!template} onClose={onClose} width={620} title="Template details" 
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim() || params.some((p) => !p.label.trim())} onClick={async () => {
        const saved = await attempt(() => api('templates.update', { id: template!.id, name, description, tags: parseTags(tags), category, params: params.map(({ key, label, enabled }) => ({ key, label, enabled })) }), 'Not saved')
        if (saved) { onClose(); onSaved() }
      }}>Save</Button></>}>
      <Quiet value={true}><div className="grid grid-cols-2 gap-3">
        <Field label="Name"><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Category"><Input value={category} maxLength={40} list="template-categories" placeholder="End card, product ad, lower third" onChange={(e) => setCategory(e.target.value)} />
          <datalist id="template-categories">{['Product ad', 'Social short', 'End card', 'Lower third', 'Title sequence', 'Logo animation', 'Explainer', 'Testimonial'].map((c) => <option key={c} value={c} />)}</datalist></Field>
        <Field label="What it is for" className="col-span-2"><Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Tags" hint="Separate with commas." className="col-span-2"><Input value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
        {!!template?.requiredAssets.length && <p className="col-span-2 text-xs text-warn">Missing: {template.requiredAssets.join(', ')}</p>}
        <div className="col-span-2">
          <div className="mb-1.5 flex items-center justify-between">
            <h3 className="label">What can be changed</h3>
            <Button size="sm" variant="ghost" busy={detecting} onClick={() => void detect()}>Detect again</Button>
          </div>
          {params.length ? (
            <ul className="max-h-64 overflow-auto rounded-sm border border-line" data-testid="template-params">
              {params.map((p) => (
                <li key={p.key} className="flex h-9 items-center gap-2 border-b border-line px-2 last:border-b-0">
                  <Input aria-label="Label" className="!h-6 w-48 shrink-0" value={p.label} maxLength={80} onChange={(e) => patch(p.key, { label: e.target.value })} />
                  <span className="w-20 shrink-0 text-2xs text-fg-3">{p.group}</span>
                  <span className="min-w-0 flex-1 truncate text-2xs text-fg-3" title={p.value}>{p.value.replace(/\n/g, ' / ')}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-fg-3">Nothing found</p>}
        </div>
      </div></Quiet>
    </Dialog>
  )
}

export function Templates() {
  const at = useApp((s) => s.libraryAt), [query, setQuery] = useState('')
  useEffect(() => setQuery(''), [at])
  return (
    <LibraryPage at={at === 'parts' ? 'Animations' : 'Templates'} query={query} onQuery={setQuery}>
      {at === 'parts' ? <Parts query={query} /> : <TemplateGrid query={query} />}
    </LibraryPage>
  )
}
