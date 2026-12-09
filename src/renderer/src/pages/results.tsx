/** How a delivered video performed (W6): typed in from the platform's own numbers, never fetched. */
import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { RESULT_PLATFORMS, RESULT_PLATFORM_LABELS, bestResult, resultLine, type Result, type ResultPlatform } from '@shared/case-study'
import { cx } from '../lib'
import { Button, Dialog, Field, IconButton, Input, Select } from '../ui'
import { useRecords } from './business-ui'

const today = () => new Date().toISOString().slice(0, 10)
const blank = () => ({ platform: 'tiktok' as ResultPlatform, link: '', views: '', retention: '', watchSeconds: '', clicks: '', sales: '', measuredAt: today(), note: '' })

/** The results of one video: a project's, a portfolio piece's, or both. */
export function ResultsPanel({ projectId = '', pieceId = '', compact }: { projectId?: string; pieceId?: string; compact?: boolean }) {
  const { items, save, remove } = useRecords('results')
  const mine = useMemo(() => (items ?? []).filter((r) => (pieceId && r.pieceId === pieceId) || (projectId && r.projectId === projectId)).sort((a, b) => b.measuredAt.localeCompare(a.measuredAt)), [items, projectId, pieceId])
  const best = bestResult(mine)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(blank)
  const num = (v: string) => (v.trim() === '' ? 0 : Number(v.replace(/[, ]/g, '')))
  const valid = [form.views, form.retention, form.watchSeconds, form.clicks, form.sales].some((v) => num(v) > 0) &&
    [form.views, form.retention, form.watchSeconds, form.clicks, form.sales].every((v) => Number.isFinite(num(v)) && num(v) >= 0) && num(form.retention) <= 100
  const add = async () => {
    const saved = await save(null, {
      projectId, pieceId: projectId ? '' : pieceId, platform: form.platform, link: form.link.trim(), views: Math.round(num(form.views)), retention: num(form.retention),
      watchSeconds: num(form.watchSeconds), clicks: Math.round(num(form.clicks)), sales: Math.round(num(form.sales)), measuredAt: form.measuredAt, note: form.note.trim()
    }, 'Result not saved')
    if (saved) { setForm(blank()); setAdding(false) }
  }
  const field = (k: keyof ReturnType<typeof blank>, label: string, placeholder?: string) => (
    <Field label={label}><Input aria-label={label} inputMode="decimal" placeholder={placeholder} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></Field>
  )
  return (
    <div className="flex flex-col gap-3" data-testid="results">
      {mine.length ? (
        <ul className="divide-y divide-line rounded-md border border-line">
          {mine.map((r: Result) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2 text-xs" data-result={r.id}>
              <span className="min-w-0 flex-1">
                <span className={cx('block truncate', r === best && 'font-medium')}>{resultLine(r) || 'No numbers'}</span>
                <span className="block truncate text-2xs text-fg-3">Measured {r.measuredAt}{r.note ? ` · ${r.note}` : ''}{r === best && mine.length > 1 ? ' · best' : ''}</span>
              </span>
              <IconButton label="Delete result" icon={Trash2} onClick={() => void remove(r.id)} />
            </li>
          ))}
        </ul>
      ) : !adding && <p className="text-xs text-fg-3">No results yet. Add the platform’s numbers a week or so after it goes out; they show on the portfolio and in case studies.</p>}
      {adding ? (
        <div className="flex flex-col gap-3 rounded-md border border-line p-3">
          <div className={cx('grid gap-3', compact ? 'grid-cols-2' : 'grid-cols-3')}>
            <Field label="Platform"><Select label="Platform" value={form.platform} onChange={(platform) => setForm({ ...form, platform })} options={RESULT_PLATFORMS.map((p) => ({ value: p, label: RESULT_PLATFORM_LABELS[p] }))} /></Field>
            {field('views', 'Views', '12,400')}
            {field('retention', 'Watched (%)', '61')}
            {field('watchSeconds', 'Average watch (s)', '18')}
            {field('clicks', 'Clicks', '0')}
            {field('sales', 'Sales', '0')}
            <Field label="Measured on"><Input aria-label="Measured on" type="date" value={form.measuredAt} onChange={(e) => setForm({ ...form, measuredAt: e.target.value })} /></Field>
            <Field label="Link" className={compact ? 'col-span-1' : 'col-span-2'}><Input aria-label="Link" placeholder="https://" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} /></Field>
          </div>
          <Field label="Note"><Input aria-label="Note" placeholder="e.g. organic only, first 7 days" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => { setAdding(false); setForm(blank()) }}>Cancel</Button>
            <Button variant="primary" disabled={!valid || !/^\d{4}-\d{2}-\d{2}$/.test(form.measuredAt)} onClick={() => void add()}>Save result</Button>
          </div>
        </div>
      ) : <div><Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add result</Button></div>}
    </div>
  )
}

export function ResultsDialog({ projectId, title, open, onClose }: { projectId: string; title: string; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title={`Results · ${title}`} description="The numbers from the platform’s own analytics. Nothing is fetched or posted; you type them in.">
      <ResultsPanel projectId={projectId} compact />
    </Dialog>
  )
}
