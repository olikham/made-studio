/** Shared pieces for the business pages: record loading, autosaving detail forms, editor choice, list layout. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import type { RecordKind, RecordTypes } from '@shared/business'
import { api, attempt, cx, useApp } from '../lib'
import { Field, Input, Select, Textarea, Tip } from '../ui'

/** Every list of a kind reloads when any page saves or removes a record of that kind. */
const changed = (kind: RecordKind) => window.dispatchEvent(new CustomEvent('studio:records', { detail: kind }))

export function useRecords<K extends RecordKind>(kind: K) {
  const [items, setItems] = useState<RecordTypes[K][] | null>(null)
  const reload = useCallback(async () => {
    const list = await attempt(() => api('records.list', { kind }), 'Could not load records')
    setItems((list ?? []) as RecordTypes[K][])
  }, [kind])
  useEffect(() => {
    void reload()
    const on = (e: Event) => { if ((e as CustomEvent).detail === kind) void reload() }
    window.addEventListener('studio:records', on)
    return () => window.removeEventListener('studio:records', on)
  }, [reload, kind])
  const save = useCallback(async (id: string | null, data: unknown, failure = 'Not saved') => {
    const record = (await attempt(() => api('records.save', { kind, id, data }), failure)) as RecordTypes[K] | undefined
    if (record) {
      setItems((list) => [record, ...(list ?? []).filter((x) => x.id !== record.id)])
      changed(kind)
    }
    return record
  }, [kind])
  const remove = useCallback(async (id: string) => {
    const done = await attempt(() => api('records.remove', { kind, id }).then(() => true), 'Not deleted')
    if (done) { setItems((list) => (list ?? []).filter((x) => x.id !== id)); changed(kind) }
    return !!done
  }, [kind])
  /** Put a record the main process returned (for example after an editor filled it in) into the list. */
  const put = useCallback((record: RecordTypes[K]) => { setItems((list) => [record, ...(list ?? []).filter((x) => x.id !== record.id)]); changed(kind) }, [kind])
  return { items, reload, save, remove, put }
}

/**
 * A local copy of one record that saves itself 600 ms after the last change. Switching record flushes
 * the pending save first, so nothing typed is lost.
 */
export function useAutosave<T extends { id: string }>(record: T | null, save: (id: string, data: T) => Promise<unknown>) {
  const [draft, setDraft] = useState<T | null>(record)
  const [state, setState] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved')
  const pending = useRef<{ data: T; timer: ReturnType<typeof setTimeout> } | null>(null)
  const flush = useCallback(async () => {
    const p = pending.current
    if (!p) return
    clearTimeout(p.timer)
    pending.current = null
    setState('saving')
    setState((await save(p.data.id, p.data)) ? 'saved' : 'error')
  }, [save])
  useEffect(() => {
    void flush()
    setDraft(record)
    setState('saved')
  }, [record?.id])
  // A record changed elsewhere (an editor filled it in) replaces the copy when nothing is pending here.
  useEffect(() => { if (!pending.current && record) setDraft(record) }, [record])
  useEffect(() => () => { void flush() }, [flush])
  const change = (patch: Partial<T>) => setDraft((d) => {
    if (!d) return d
    const next = { ...d, ...patch }
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = { data: next, timer: setTimeout(() => void flush(), 600) }
    setState('dirty')
    return next
  })
  return { draft, change, state, flush }
}

export const SaveState = ({ state }: { state: 'saved' | 'saving' | 'dirty' | 'error' }) => (
  <span role="status" className={cx('text-2xs', state === 'error' ? 'text-bad' : 'text-fg-4')}>
    {state === 'saving' ? 'Saving' : state === 'dirty' ? 'Unsaved' : state === 'error' ? 'Not saved: check the highlighted fields' : 'Saved'}
  </span>
)

/** List on the left, the selected record on the right. */
export function MasterDetail({ list, detail, width = 380 }: { list: ReactNode; detail: ReactNode; width?: number }) {
  return (
    <div className="grid h-full min-h-0" style={{ gridTemplateColumns: `minmax(280px, ${width}px) minmax(0, 1fr)` }}>
      <div className="flex min-h-0 flex-col border-r border-line">{list}</div>
      <div className="min-h-0 overflow-auto">{detail}</div>
    </div>
  )
}

export function ListRow({ selected, onClick, title, meta, aside, testId }: { selected: boolean; onClick: () => void; title: ReactNode; meta?: ReactNode; aside?: ReactNode; testId?: string }) {
  return (
    <button type="button" onClick={onClick} aria-current={selected || undefined} data-testid={testId}
      className={cx('flex w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left transition-colors duration-100', selected ? 'bg-hover shadow-[inset_2px_0_0_var(--accent)]' : 'hover:bg-hover/60')}>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        {meta && <span className="block truncate text-2xs text-fg-3">{meta}</span>}
      </span>
      {aside && <span className="shrink-0 text-right text-2xs text-fg-3">{aside}</span>}
    </button>
  )
}

export const Section = ({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={cx('border-b border-line px-6 py-5', className)}>
    <div className="mb-3.5 flex items-center justify-between gap-2"><h3 className="text-sm font-semibold tracking-[-0.005em] text-fg">{title}</h3>{action}</div>
    {children}
  </section>
)

/** Marks a value an editor read from the original message. Editing the field confirms it. */
export const Inferred = ({ show }: { show: boolean }) => show ? (
  <Tip label="Read by an editor from the original message. Edit the field to confirm it.">
    <span className="inline-flex items-center gap-0.5 rounded-sm bg-accent-soft px-1 text-2xs font-medium text-accent" data-inferred><Sparkles size={10} />AI</span>
  </Tip>
) : null

type Bind = { value: string; onChange: (v: string) => void }
export const TextField = ({ label, hint, multiline, rows = 3, type, placeholder, extra, className, ...b }: Bind & { label: string; hint?: string; multiline?: boolean; rows?: number; type?: string; placeholder?: string; extra?: ReactNode; className?: string }) => (
  <Field label={label} hint={hint} className={className} aside={extra}>
    {multiline
      ? <Textarea rows={rows} value={b.value} placeholder={placeholder} onChange={(e) => b.onChange(e.target.value)} />
      : <Input type={type} value={b.value} placeholder={placeholder} onChange={(e) => b.onChange(e.target.value)} />}
  </Field>
)

export const NumberField = ({ label, value, onChange, hint, step = 'any', nullable, aside }: { label: string; value: number | null; onChange: (v: number | null) => void; hint?: string; step?: string; nullable?: boolean; aside?: ReactNode }) => (
  <Field label={label} hint={hint} aside={aside}>
    <Input type="number" min={0} step={step} className="tnum" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? (nullable ? null : 0) : Number(e.target.value))} />
  </Field>
)

export const listText = (xs: string[]) => xs.join(', ')
export const parseList = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean)

/** A comma list edited as free text: the typed text is kept until focus leaves, so commas can be typed. */
export function ListField({ label, value, onChange, hint, extra }: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string; extra?: ReactNode }) {
  const [text, setText] = useState(listText(value))
  const focused = useRef(false)
  useEffect(() => { if (!focused.current) setText(listText(value)) }, [value.join('\u0000')])
  return (
    <Field label={label} hint={hint} aside={extra}>
      <Input value={text} onFocus={() => { focused.current = true }} onBlur={() => { focused.current = false; setText(listText(parseList(text))) }}
        onChange={(e) => { setText(e.target.value); onChange(parseList(e.target.value)) }} />
    </Field>
  )
}

/** Which signed-in editor answers business questions. Remembered across pages. */
export function useAskEditor(): [string, (id: string) => void, boolean] {
  const editors = useApp((s) => s.editors) ?? []
  const ready = editors.filter((e) => e.signedIn)
  const saved = localStorage.getItem('business-editor')
  const fallback = useApp((s) => s.settings?.defaultEditor) ?? ''
  const [id, setId] = useState(saved ?? '')
  const chosen = ready.find((e) => e.id === id) ?? ready.find((e) => e.id === fallback) ?? ready[0]
  return [chosen?.id ?? '', (next) => { localStorage.setItem('business-editor', next); setId(next) }, ready.length > 0]
}

export function AskEditorSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const editors = (useApp((s) => s.editors) ?? []).filter((e) => e.signedIn)
  if (!editors.length) {
    return <button type="button" className="text-2xs text-fg-3 underline hover:text-fg-2" onClick={() => useApp.setState({ editorsDialog: true })}>Sign in an editor to use AI help</button>
  }
  return <Select label="Editor for AI help" className="!h-6 w-44 text-xs" value={value} onChange={onChange} options={editors.map((e) => ({ value: e.id, label: `Ask ${e.name}` }))} />
}

export const today = () => new Date().toISOString().slice(0, 10)
export const thisMonth = () => new Date().toISOString().slice(0, 7)
export const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const shortDate = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')

export async function copy(text: string, what = 'Copied') {
  await navigator.clipboard.writeText(text)
  toast.success(what)
}
