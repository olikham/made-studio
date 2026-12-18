/** The places in Settings that hold more than a few switches. Each is one card, opened from its own tile. */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, CircleX, FolderOpen, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { KIND_LABELS, type BinEntry } from '@shared/business'
import { isBusinessKind } from '@shared/mode'
import { comboOf, keyLabel, SHORTCUTS, shortcutProblem, type ShortcutId } from '@shared/shortcuts'
import { formatBytes, TIDY_DAYS, type ArchiveInfo, type ProjectUsage, type StorageUsage, type TidyPlan } from '@shared/storage'
import type { HealthCheck, HouseSkill, Settings } from '@shared/types'
import { api, attempt, cx, useApp, useBusiness, useShortcuts } from '../lib'
import { Button, Dialog, Field, IconButton, Input, Segmented, Select, Spinner, Switch, Textarea, Tip } from '../ui'

export const Card = ({ name, children }: { name: string; children: ReactNode }) => (
  <section data-settings-section={name} aria-label={name} className="rise-in glass flex max-w-[720px] flex-col gap-4 rounded-2xl p-6">{children}</section>
)

/** Text and number settings save when the field loses focus. */
export function Saved({ name, label, hint, type = 'text', folder, rows }: { name: keyof Settings; label: string; hint?: string; type?: 'text' | 'number'; folder?: boolean; rows?: number }) {
  const value = String(useApp((s) => s.settings![name]))
  const save = (next: string) => { if (next !== value) void useApp.getState().saveSettings({ [name]: type === 'number' ? Number(next) : next }) }
  return (
    <Field label={label} hint={hint}>
      <span className="flex gap-2">
        {rows ? <Textarea key={value} aria-label={label} rows={rows} defaultValue={value} onBlur={(e) => save(e.target.value)} />
          : <Input key={value} type={type} defaultValue={value} onBlur={(e) => save(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />}
        {folder && <Button icon={FolderOpen} onClick={async () => { const dir = await api('dialog.folder', { title: label }); if (dir) save(dir) }}>Browse</Button>}
      </span>
    </Field>
  )
}

/** The user's own skills that editors read before creative decisions: their taste, carried into every project. */
export function HouseSkills() {
  const [skills, setSkills] = useState<HouseSkill[] | null>(null)
  useEffect(() => { void attempt(() => api('skills.list'), 'Could not read your skills').then((s) => setSkills(s ?? [])) }, [])
  if (!skills) return null
  if (!skills.length) return <p className="text-xs text-fg-3">No skills found</p>
  const toggle = (name: string, on: boolean) => {
    const next = skills.map((s) => (s.name === name ? { ...s, on } : s))
    setSkills(next)
    // Made Studio's own skills are on unless switched off, so an off one is remembered as "-name".
    void useApp.getState().saveSettings({ houseSkills: [...next.filter((s) => s.on).map((s) => s.name), ...next.filter((s) => s.bundled && !s.on).map((s) => `-${s.name}`)] })
  }
  const tag = (s: HouseSkill) => [s.bundled ? 'Made Studio' : null, s.video ? 'made for HyperFrames' : null, s.adobe ? 'needs Adobe' : null].filter(Boolean).join(' · ')
  // What a skill is and does shows on hover: the wall of descriptions was longer than anything else in Settings.
  const row = (s: HouseSkill) => <div key={s.name} data-own><Switch checked={s.on} onChange={(on) => toggle(s.name, on)} label={s.name}
    hint={[tag(s), s.description.length > 160 ? `${s.description.slice(0, 160).trimEnd()}…` : s.description].filter(Boolean).join('. ')} /></div>
  const video = skills.filter((s) => s.video)
  const other = skills.filter((s) => !s.video)
  const othersOn = other.filter((s) => s.on).length
  return (
    <div className="flex flex-col gap-3" data-testid="house-skills">
      {video.map(row)}
      {other.length > 0 && (
        <details className="group" open={othersOn > 0 || !video.length}>
          <summary className="cursor-default text-xs text-fg-2 select-none hover:text-fg">More ({other.length})</summary>
          <div className="mt-3 flex flex-col gap-3">{other.map(row)}</div>
        </details>
      )}
    </div>
  )
}

export function Health() {
  const [checks, setChecks] = useState<HealthCheck[] | null>(null)
  const run = useCallback(async () => { setChecks(null); setChecks((await attempt(() => api('app.health'), 'Health check failed')) ?? []) }, [])
  useEffect(() => { void run() }, [run])
  return (
    <Card name="Health">
      <div>
        {!checks ? Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton mb-1 h-7 rounded-sm" />) : checks.map((c) => {
          const Icon = c.status === 'ok' ? CircleCheck : c.status === 'warn' ? CircleAlert : CircleX
          return (
            <div key={c.id} data-health={c.id} data-state={c.status} className="flex items-start gap-2.5 border-b border-line py-1.5">
              <Icon size={14} aria-label={c.status} className={cx('mt-0.5 shrink-0', c.status === 'ok' ? 'text-ok' : c.status === 'warn' ? 'text-warn' : 'text-bad')} />
              <span className="w-52 shrink-0" title={c.detail}>{c.label}</span>
              {/* Working things need no words. What is wrong says so, with what to do about it. */}
              {c.status !== 'ok' && <span className="selectable min-w-0 flex-1 text-xs break-words text-fg-3">{c.detail}{c.fix && <span className="block text-fg-2">{c.fix}</span>}</span>}
            </div>
          )
        })}
      </div>
      <div><Button icon={RotateCcw} disabled={!checks} onClick={run}>Run again</Button></div>
    </Card>
  )
}

export function Shortcuts() {
  const overrides = useApp((st) => st.settings!.shortcuts)
  const current = useShortcuts()
  const [recording, setRecording] = useState<ShortcutId | null>(null)
  const [problem, setProblem] = useState<{ id: ShortcutId; text: string } | null>(null)
  const save = (next: Record<string, string>) => void useApp.getState().saveSettings({ shortcuts: next })
  const assign = (id: ShortcutId, combo: string) => {
    const issue = shortcutProblem(id, combo, current)
    if (issue) { setProblem({ id, text: issue }); return }
    const def = SHORTCUTS.find((s) => s.id === id)!
    const { [id]: _old, ...rest } = overrides
    save(combo === def.keys ? rest : { ...rest, [id]: combo })
    setProblem(null)
    setRecording(null)
  }
  const [scope, setScope] = useState<'global' | 'editor'>('global')
  const rows = SHORTCUTS.filter((s) => s.scope === scope).map((s) => {
    const changed = s.id in overrides
    const live = recording === s.id
    return (
      <li key={s.id} className="flex h-8 items-center gap-2 border-b border-line" data-shortcut={s.id}>
        <span className="flex-1">{s.label}</span>
        {problem?.id === s.id && <span role="alert" className="text-2xs text-bad">{problem.text}</span>}
        <button type="button" data-recording={live || undefined} aria-label={live ? `Press the new keys for ${s.label}` : `Change the keys for ${s.label}`}
          className={cx('min-w-28 rounded-sm border px-2 py-0.5 text-right text-xs', live ? 'border-accent text-accent' : 'border-line-strong text-fg-2 hover:border-fg-4')}
          onClick={() => { setProblem(null); setRecording(live ? null : s.id) }}
          onBlur={() => live && setRecording(null)}
          onKeyDown={(e) => {
            if (!live) return
            e.preventDefault(); e.stopPropagation()
            if (e.key === 'Escape') { setRecording(null); setProblem(null); return }
            const combo = comboOf(e.nativeEvent)
            if (combo) assign(s.id, combo)
          }}>
          {live ? 'Press keys…' : keyLabel(current[s.id])}
        </button>
        <button type="button" className={cx('w-10 text-2xs', changed ? 'text-fg-3 hover:text-fg' : 'invisible')} disabled={!changed}
          onClick={() => { const { [s.id]: _old, ...rest } = overrides; save(rest); setProblem(null) }}>Reset</button>
      </li>
    )
  })
  return (
    <Card name="Shortcuts">
      <div><Segmented label="Where they work" value={scope} onChange={setScope} options={[{ value: 'global', label: 'Anywhere' }, { value: 'editor', label: 'Editor' }]} /></div>
      <ul>{rows}</ul>
      <div><Button disabled={!Object.keys(overrides).length} onClick={() => { save({}); setProblem(null) }}>Reset all</Button></div>
    </Card>
  )
}

export function Backups() {
  const keep = useApp((st) => st.settings!.backupKeep)
  const [info, setInfo] = useState<{ count: number; latest: string | null; dir: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void api('app.backups').then(setInfo, () => setInfo(null)) }, [])
  return (
    <Card name="Backups">
      <Field label="Backups to keep" hint="Your projects, conversations and records, saved once a day. Footage is not in them: back up your projects folder yourself."><Select label="Backups to keep" value={String(keep)} onChange={(v) => void useApp.getState().saveSettings({ backupKeep: Number(v) })} options={[3, 7, 14, 30, 90].map((n) => ({ value: String(n), label: `${n}` }))} /></Field>
      {info && <p className="tnum text-xs text-fg-2" role="status">{info.count ? `${info.count} kept · latest ${new Date(info.latest!).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'No backups yet'}</p>}
      <div className="flex gap-2">
        <Button busy={busy} onClick={async () => { setBusy(true); const next = await attempt(() => api('app.backupNow'), 'Backup failed'); setBusy(false); if (next) { setInfo(next); toast.success('Database backed up') } }}>Back up now</Button>
        {info && <Button icon={FolderOpen} onClick={() => void attempt(() => api('shell.openPath', { path: info.dir }))}>Open folder</Button>}
      </div>
    </Card>
  )
}

const SPACE = [['footage', 'Footage', 'bg-accent'], ['renders', 'Exports', 'bg-ok'], ['history', 'History', 'bg-warn'], ['logs', 'Logs', 'bg-fg-3'], ['other', 'Other', 'bg-fg-4']] as const satisfies readonly (readonly [keyof ProjectUsage, string, string])[]

/** One thing that takes space, as long as its share of the biggest. What is in it shows on hover. */
function Bar({ name, size, most, parts }: { name: string; size: number; most: number; parts: { label: string; tone: string; size: number }[] }) {
  return (
    <Tip label={parts.filter((p) => p.size > 0).map((p) => `${p.label} ${formatBytes(p.size)}`).join(' · ') || 'Empty'} side="top">
      <li className="grid grid-cols-[180px_minmax(0,1fr)_72px] items-center gap-3 text-xs">
        <span data-own className="truncate">{name}</span>
        <span aria-hidden className="h-2"><span className="flex h-full min-w-1 gap-px overflow-hidden rounded-full" style={{ width: `${(size / most) * 100}%` }}>
          {parts.map((p) => p.size > 0 && <span key={p.label} className={p.tone} style={{ flex: p.size }} />)}
        </span></span>
        <span className="tnum text-right text-fg-3">{formatBytes(size)}</span>
      </li>
    </Tip>
  )
}

/** Space used, a tidy to the Recycle Bin, and archived projects (W4). */
export function Storage() {
  const business = useBusiness()
  const [usage, setUsage] = useState<StorageUsage | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const [archives, setArchives] = useState<ArchiveInfo[] | null>(null)
  const [tidyOpen, setTidyOpen] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)
  const loadArchives = () => void api('storage.archives').then(setArchives, () => setArchives([]))
  useEffect(loadArchives, [])
  const measure = async () => { setMeasuring(true); const u = await attempt(() => api('storage.usage'), 'Could not measure'); setMeasuring(false); if (u) setUsage(u) }
  useEffect(() => { void measure() }, [])
  const most = Math.max(1, ...(usage ? [...usage.projects.map((p) => p.total), ...usage.caches.map((c) => c.size)] : []))
  return (
    <Card name="Storage">
      {!usage ? <div className="h-40">{measuring && <Spinner label="Measuring" />}</div> : (
        <div data-testid="storage-usage" className="flex flex-col gap-4">
          <p role="status" className="tnum font-display text-[56px] leading-none">{formatBytes(usage.total)}</p>
          <ul className="flex flex-col gap-2.5">
            {[...usage.projects].sort((a, b) => b.total - a.total).slice(0, 8).map((p) => <Bar key={p.id} name={p.name} size={p.total} most={most} parts={SPACE.map(([key, label, tone]) => ({ label, tone, size: p[key] }))} />)}
            {usage.caches.map((c) => <Bar key={c.label} name={c.label} size={c.size} most={most} parts={[{ label: 'Rebuilt when needed', tone: 'bg-fg-4', size: c.size }]} />)}
          </ul>
        </div>
      )}
      <div className="flex gap-2">
        <Button icon={Trash2} onClick={() => setTidyOpen(true)}>Tidy…</Button>
        <IconButton label="Measure again" icon={RotateCcw} disabled={measuring} onClick={() => void measure()} />
      </div>
      <div className="flex flex-col gap-2">
        {!!archives?.length && <h3 className="text-xs font-medium">Archived</h3>}
        {!!archives?.length && (
          <ul className="divide-y divide-line rounded-md border border-line" data-testid="archive-list">
            {archives.map((a) => (
              <li key={a.path} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1">
                  <span data-own className="block truncate">{a.name}</span>
                  <span className="tnum block text-2xs text-fg-3">{[business && a.client, new Date(a.archivedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), formatBytes(a.size)].filter(Boolean).join(' · ')}</span>
                </span>
                {a.restored ? <span className="text-2xs text-fg-3">In Made Studio</span> : (
                  <Button size="sm" icon={RotateCcw} busy={restoring === a.path} disabled={!!restoring} onClick={async () => {
                    setRestoring(a.path)
                    const p = await attempt(() => api('storage.restore', { path: a.path }), 'Not restored')
                    setRestoring(null)
                    if (p) { toast.success(`${p.name} restored`, { description: p.dir }); await useApp.getState().loadProjects(); loadArchives() }
                  }}>Restore</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!!archives?.length && <div><Button size="sm" variant="ghost" icon={FolderOpen} onClick={() => void attempt(() => api('shell.openPath', { path: useApp.getState().settings!.archiveDir }), 'The archive folder does not exist yet')}>Open folder</Button></div>}
      </div>
      <TidyDialog open={tidyOpen} onClose={() => setTidyOpen(false)} onDone={() => { if (usage) void measure() }} />
    </Card>
  )
}

function TidyDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [days, setDays] = useState(30)
  const [plan, setPlan] = useState<TidyPlan | null>(null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setPlan(null)
    void attempt(() => api('storage.tidyPlan', { days }), 'Could not work out the tidy').then((p) => { if (p) { setPlan(p); setOff(new Set()) } })
  }, [open, days])
  const chosen = plan?.items.filter((i) => !off.has(i.key)) ?? []
  const bytes = chosen.reduce((n, i) => n + i.size, 0)
  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose() }} title="Tidy storage"
      description="Draft and review renders that were never delivered (the newest of each project stays), caches that rebuild themselves, and review pages of projects that are gone. Everything goes to the Recycle Bin."
      footer={<>
        <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!chosen.length} onClick={async () => {
          setBusy(true)
          const r = await attempt(() => api('storage.tidy', { days, keys: chosen.map((i) => i.key) }), 'Tidy failed')
          setBusy(false)
          if (!r) return
          if (r.failed.length) toast.warning(`${r.count} moved to the Recycle Bin, ${r.failed.length} could not be moved`, { description: r.failed.slice(0, 3).join(', ') })
          else toast.success(`${formatBytes(r.bytes)} moved to the Recycle Bin`)
          onClose(); onDone()
        }}>{chosen.length ? `Move ${chosen.length} to the Recycle Bin (${formatBytes(bytes)})` : 'Nothing to move'}</Button>
      </>}>
      <div className="flex flex-col gap-3">
        <Field label="Renders older than"><Select label="Renders older than" value={String(days)} onChange={(v) => setDays(Number(v))} options={TIDY_DAYS.map((d) => ({ value: String(d), label: `${d} days` }))} /></Field>
        {!plan ? <p className="text-xs text-fg-3">Working it out…</p> : !plan.items.length ? <p className="text-xs text-fg-3" role="status">Nothing to tidy.</p> : (
          <ul className="max-h-72 divide-y divide-line overflow-auto rounded-md border border-line" data-testid="tidy-list">
            {plan.items.map((i) => (
              <li key={i.key}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-xs">
                  <input type="checkbox" checked={!off.has(i.key)} onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(i.key); else n.add(i.key); return n })} />
                  <span className="min-w-0 flex-1"><span className="block truncate">{i.label}</span><span className="block truncate text-2xs text-fg-3" title={i.path}>{i.detail}</span></span>
                  <span className="tnum shrink-0 text-fg-3">{formatBytes(i.size)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  )
}

/** Deleted styles and business records, kept for 30 days (W5). */
export function Bin() {
  const business = useBusiness()
  const [saved, setItems] = useState<BinEntry[] | null>(null)
  const items = saved && saved.filter((e) => business || !isBusinessKind(e.kind))
  const [confirm, setConfirm] = useState<BinEntry | null>(null)
  const load = () => void api('records.bin').then(setItems, () => setItems([]))
  useEffect(() => {
    load()
    const on = () => load()
    window.addEventListener('studio:records', on)
    return () => window.removeEventListener('studio:records', on)
  }, [])
  const changed = (kind: string) => window.dispatchEvent(new CustomEvent('studio:records', { detail: kind }))
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return (
    <Card name="Bin">
      {items === null ? null : !items.length ? <p className="text-xs text-fg-3" role="status">Empty</p> : (
        <ul className="divide-y divide-line rounded-md border border-line" data-testid="bin-list">
          {items.map((e) => (
            <li key={`${e.kind}-${e.id}`} className="flex items-center gap-3 px-3 py-2 text-xs">
              <span className="min-w-0 flex-1">
                <span data-own className="block truncate" title={e.label}>{e.label}</span>
                <span className="tnum block text-2xs text-fg-3" title={`Deleted ${new Date(e.deletedAt).toLocaleString('en-GB')}`}>{KIND_LABELS[e.kind]} · gone for good {day(e.purgeAt)}</span>
              </span>
              <Button size="sm" icon={RotateCcw} onClick={async () => { if (await attempt(() => api('records.restore', { kind: e.kind, id: e.id }).then(() => true), 'Could not restore it')) { toast.success(`${KIND_LABELS[e.kind]} restored`); changed(e.kind) } }}>Restore</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(e)}>Delete for good</Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title="Delete for good?" description={confirm ? `${KIND_LABELS[confirm.kind]}: ${confirm.label}. This cannot be undone.` : ''}
        footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>Keep it</Button><Button variant="danger" onClick={async () => {
          const e = confirm!; setConfirm(null)
          if (await attempt(() => api('records.purge', { kind: e.kind, id: e.id }).then(() => true), 'Could not delete it')) { toast.success('Deleted for good'); load() }
        }}>Delete for good</Button></>}>{null}</Dialog>
    </Card>
  )
}

