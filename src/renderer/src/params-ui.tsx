/** Editing composition parameters: one field per value, grouped. Used by the editor and New video. */
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import { fromFile, fromProject, invalidValue, type Param } from '@shared/params'
import type { Asset } from '@shared/types'
import { api, attempt, cx } from './lib'
import { Button, Empty, Field, Input, Select, Textarea } from './ui'
import { useAssets } from './pages/assets'

const GROUPS: Param['group'][] = ['Text', 'Colours', 'Typography', 'Media', 'Timing']
const FONTS = ['Inter, sans-serif', 'Geist, sans-serif', "'Helvetica Neue', Arial, sans-serif", 'Georgia, serif', "'JetBrains Mono', monospace", 'system-ui, sans-serif']
const hex = (v: string) => /^#[0-9a-f]{6}$/i.test(v) ? v : /^#[0-9a-f]{3}$/i.test(v) ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : null

export function ParamField({ param, value, onChange, assets }: { param: Param; value: string; onChange: (v: string) => void; assets?: Asset[] }) {
  const problem = value === param.value ? null : invalidValue(param.type, value)
  const changed = value !== param.value
  const aside = changed ? <button type="button" className="text-2xs text-fg-3 hover:text-fg" onClick={() => onChange(param.value)}>Reset</button> : undefined
  let control
  if (param.type === 'text') {
    control = value.includes('\n') || value.length > 48
      ? <Textarea aria-label={param.label} rows={Math.min(5, value.split('\n').length + 1)} value={value} onChange={(e) => onChange(e.target.value)} />
      : <Input aria-label={param.label} value={value} onChange={(e) => onChange(e.target.value)} />
  } else if (param.type === 'color') {
    const swatch = hex(value)
    control = (
      <div className="flex items-center gap-1.5">
        <input type="color" aria-label={`${param.label} colour`} disabled={!swatch} value={swatch ?? '#000000'} onChange={(e) => onChange(e.target.value)}
          className="h-7 w-9 shrink-0 cursor-default rounded-sm border border-line bg-transparent p-0.5 disabled:opacity-40" />
        <Input aria-label={param.label} className="font-mono" value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
    )
  } else if (param.type === 'font') {
    const id = `fonts-${param.key.replace(/[^\w]/g, '')}`
    control = <><Input aria-label={param.label} list={id} value={value} onChange={(e) => onChange(e.target.value)} /><datalist id={id}>{FONTS.map((f) => <option key={f} value={f} />)}</datalist></>
  } else if (param.type === 'number') {
    control = (
      <div className="flex items-center gap-1.5">
        <Input aria-label={param.label} type="number" step="any" className="tnum" value={value} onChange={(e) => onChange(e.target.value)} />
        <span className="w-6 text-2xs text-fg-3">{param.unit}</span>
      </div>
    )
  } else {
    const kind = param.unit === 'image' ? 'image' : param.unit === 'audio' ? 'audio' : 'video'
    const current = fromProject(param.file, value)
    const options = (assets ?? []).filter((a) => a.kind === kind && !a.missing).map((a) => ({ value: fromFile(param.file, a.relPath), label: a.relPath }))
    if (!options.some((o) => o.value === value)) options.unshift({ value, label: current ?? value })
    control = <Select label={param.label} value={value} onChange={onChange} options={options} />
  }
  return (
    <Field label={param.label} hint={problem ?? undefined} aside={aside}>
      <div className={cx(problem && '[&_input]:border-bad')}>{control}</div>
    </Field>
  )
}

/** All parameters grouped, with a compact header per group. */
export function ParamGroups({ params, values, onChange, assets }: { params: Param[]; values: Record<string, string>; onChange: (key: string, v: string) => void; assets?: Asset[] }) {
  const files = [...new Set(params.map((p) => p.file))]
  return (
    <div className="flex flex-col gap-4">
      {GROUPS.map((group) => {
        const list = params.filter((p) => p.group === group)
        if (!list.length) return null
        return (
          <section key={group} className="flex flex-col gap-2.5" data-param-group={group}>
            <h3 className="label">{group}</h3>
            {list.map((p) => (
              <div key={p.key}>
                <ParamField param={p} value={values[p.key] ?? p.value} onChange={(v) => onChange(p.key, v)} assets={assets} />
                {files.length > 1 && <p className="mt-0.5 font-mono text-[10px] text-fg-4">{p.file}</p>}
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}

/** The editor's Parameters tab: change values in place, with a checkpoint before and after. */
export function ProjectParams({ projectId, busy }: { projectId: string; busy: boolean }) {
  const [params, setParams] = useState<Param[] | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState('')
  const { assets } = useAssets(projectId)
  const load = async () => {
    const list = await attempt(() => api('params.list', { projectId }), 'Could not read the composition')
    setParams(list ?? [])
  }
  useEffect(() => {
    void load()
    const on = (e: Event) => { if ((e as CustomEvent).detail === projectId) void load() }
    window.addEventListener('studio:project-files', on)
    return () => window.removeEventListener('studio:project-files', on)
  }, [projectId])
  const edits = useMemo(() => Object.fromEntries(Object.entries(values).filter(([k, v]) => params?.find((p) => p.key === k)?.value !== v)), [values, params])
  const count = Object.keys(edits).length
  const invalid = (params ?? []).some((p) => p.key in edits && invalidValue(p.type, edits[p.key]))
  const shown = (params ?? []).filter((p) => !query || `${p.label} ${p.value}`.toLowerCase().includes(query.toLowerCase()))

  const apply = async () => {
    setSaving(true)
    const result = await attempt(() => api('params.apply', { projectId, values: edits }), 'Not changed')
    setSaving(false)
    if (!result) return
    setValues({})
    await load()
    if (result.missing.length) toast.warning(`Changed ${result.changed}. Not found: ${result.missing.join(', ')}`, { description: 'The composition changed since it was read.' })
    else toast.success(`Changed ${result.changed} ${result.changed === 1 ? 'value' : 'values'}`, { description: 'Checkpoints were saved before and after.' })
  }

  if (params === null) return <div className="space-y-2 p-2.5">{Array.from({ length: 5 }, (_, i) => <div key={i} className="skeleton h-10 rounded-sm" />)}</div>
  if (!params.length) {
    return <Empty icon={SlidersHorizontal} title="No parameters found">Give text elements an id or a data-param attribute, or put colours, fonts and timings in CSS variables. An editor can do this for you.</Empty>
  }
  return (
    <div className="flex h-full flex-col" data-testid="params-panel">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line p-2">
        <Input aria-label="Filter parameters" placeholder="Filter" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2.5">
        <ParamGroups params={shown} values={values} assets={assets ?? []} onChange={(key, v) => setValues((s) => ({ ...s, [key]: v }))} />
      </div>
      <div className="flex shrink-0 items-center gap-1.5 border-t border-line p-2">
        <span role="status" className="flex-1 text-2xs text-fg-3">{busy ? 'Wait for the current edit or render.' : count ? `${count} unsaved ${count === 1 ? 'change' : 'changes'}` : 'Edits the composition files directly.'}</span>
        <Button size="sm" variant="ghost" icon={RotateCcw} disabled={!count || saving} onClick={() => setValues({})}>Reset</Button>
        <Button size="sm" variant="primary" busy={saving} disabled={!count || invalid || busy} onClick={() => void apply()}>Apply</Button>
      </div>
    </div>
  )
}
