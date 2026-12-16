import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, CircleX, FolderOpen, RotateCcw, Trash2 } from 'lucide-react'
import { FORMATS, PROVIDER_LABEL, type FormatId, type HealthCheck, type HouseSkill, type Settings } from '@shared/types'
import { toast } from 'sonner'
import { comboOf, keyLabel, SHORTCUTS, shortcutProblem, type ShortcutId } from '@shared/shortcuts'
import { api, attempt, cx, useApp, useBusiness, useShortcuts } from '../lib'
import { EditorsManager, MANUAL } from '../editors'
import { Button, Dialog, Field, Input, Page, Segmented, Select, Switch, Textarea } from '../ui'
import { isBusinessKind } from '@shared/mode'
import { BIN_DAYS, KIND_LABELS, type BinEntry } from '@shared/business'
import { formatBytes, TIDY_DAYS, type ArchiveInfo, type StorageUsage, type TidyPlan } from '@shared/storage'

const slug = (title: string) => `settings-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section id={slug(title)} data-settings-section={title} className="mx-6 mb-4 grid max-w-[860px] scroll-mt-6 grid-cols-[200px_minmax(0,560px)] gap-6 rounded-2xl glass px-6 py-6 backdrop-blur-sm first:mt-6">
    <h2 className="text-[17px] font-semibold tracking-[-0.015em]">{title}</h2>
    <div className="flex flex-col gap-3">{children}</div>
  </section>
)

/** Text and number settings save when the field loses focus. */
function Saved({ name, label, hint, type = 'text', folder, rows }: { name: keyof Settings; label: string; hint?: string; type?: 'text' | 'number'; folder?: boolean; rows?: number }) {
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
function HouseSkills() {
  const [skills, setSkills] = useState<HouseSkill[] | null>(null)
  useEffect(() => { void attempt(() => api('skills.list'), 'Could not read your skills').then((s) => setSkills(s ?? [])) }, [])
  if (!skills) return null
  if (!skills.length) return <p className="text-xs text-fg-3">No skills found in your Claude skills folder (.claude/skills in your home folder).</p>
  const toggle = (name: string, on: boolean) => {
    const next = skills.map((s) => (s.name === name ? { ...s, on } : s))
    setSkills(next)
    // Made Studio's own skills are on unless switched off, so an off one is remembered as "-name".
    void useApp.getState().saveSettings({ houseSkills: [...next.filter((s) => s.on).map((s) => s.name), ...next.filter((s) => s.bundled && !s.on).map((s) => `-${s.name}`)] })
  }
  const tag = (s: HouseSkill) => [s.bundled ? 'Made Studio' : null, s.video ? 'made for HyperFrames' : null, s.adobe ? 'needs Adobe' : null].filter(Boolean).join(' · ')
  const row = (s: HouseSkill) => <Switch key={s.name} clamp checked={s.on} onChange={(on) => toggle(s.name, on)} label={tag(s) ? `${s.name} · ${tag(s)}` : s.name}
    hint={s.adobe ? `Uses Adobe tools you don't have (After Effects or Premiere), so it is not switched on for you. ${s.description}` : s.description} />
  const video = skills.filter((s) => s.video)
  const other = skills.filter((s) => !s.video)
  const othersOn = other.filter((s) => s.on).length
  return (
    <div className="flex flex-col gap-3" data-testid="house-skills">
      {video.length ? video.map(row) : <p className="text-xs text-fg-3">None of your skills mention HyperFrames yet. You can still switch any of them on below.</p>}
      {other.length > 0 && (
        <details className="group" open={othersOn > 0}>
          <summary className="cursor-default text-xs text-fg-2 select-none hover:text-fg">Other skills ({other.length}{othersOn ? `, ${othersOn} on` : ''})</summary>
          <div className="mt-3 flex flex-col gap-3">{other.map(row)}</div>
        </details>
      )}
    </div>
  )
}

function Health() {
  const [checks, setChecks] = useState<HealthCheck[] | null>(null)
  const run = useCallback(async () => { setChecks(null); setChecks((await attempt(() => api('app.health'), 'Health check failed')) ?? []) }, [])
  useEffect(() => { void run() }, [run])
  return (
    <Group title="System health">
      <div>
        {!checks ? Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton mb-1 h-7 rounded-sm" />) : checks.map((c) => {
          const Icon = c.status === 'ok' ? CircleCheck : c.status === 'warn' ? CircleAlert : CircleX
          return (
            <div key={c.id} data-health={c.id} data-state={c.status} className="flex items-start gap-2.5 border-b border-line py-1.5">
              <Icon size={14} aria-label={c.status} className={cx('mt-0.5 shrink-0', c.status === 'ok' ? 'text-ok' : c.status === 'warn' ? 'text-warn' : 'text-bad')} />
              <span className="w-44 shrink-0">{c.label}</span>
              <span className="selectable min-w-0 flex-1 text-xs break-words text-fg-3">{c.detail}{c.fix && <span className="block text-fg-2">{c.fix}</span>}</span>
            </div>
          )
        })}
      </div>
      <div><Button icon={RotateCcw} disabled={!checks} onClick={run}>Run again</Button></div>
    </Group>
  )
}

const ALWAYS_ON = [
  'Project folders, the project manifest and agent instructions when a video is created',
  'A checkpoint before every edit, restore and parameter change',
  'The preview reloads after files change',
  'Every finished render is verified and recorded',
  'Delivery folders are created when you deliver'
]
const alwaysAsks = (business: boolean) => [
  ...(business ? [
    ['Messages', 'Never sent by Made Studio. Drafts are copied and sent by you.'],
    ['Publishing', 'Portfolio pieces are marked published only by you, and client work needs permission. Your website is never changed.'],
    ['Money', 'Nothing is bought or paid. Finance records are what you enter.']
  ] : [['Sharing', 'Nothing is sent or published. Videos and review pages stay on this computer until you share them.']]),
  ['Deleting', 'Files go to the Recycle Bin after you confirm.'],
  [business ? 'Client data' : 'Your files', 'Project content goes to Anthropic or OpenAI only after you allow it below, and only when you start an edit or ask an editor.']
]

function Automation() {
  const s = useApp((st) => st.settings!)
  const save = (patch: Partial<Settings['automation']>) => void useApp.getState().saveSettings({ automation: { ...s.automation, ...patch } })
  return (
    <Group title="Automation">
      <Switch checked={s.automation.checkAfterEdit} onChange={(checkAfterEdit) => save({ checkAfterEdit })} label="Check the composition after each edit" hint="Runs hyperframes check when an editor changes the video, and shows the result in the conversation." />
      <Switch checked={s.automation.reviewRound} onChange={(reviewRound) => save({ reviewRound })} label="Send a fix round when an editor skips its review" hint="Made Studio always takes the review frames after an edit. When Claude did not look at its own, or the editor is ChatGPT, it sends them back once to fix." />
      <Switch checked={s.automation.draftRender} onChange={(draftRender) => save({ draftRender })} label="Queue a draft render after a successful edit" hint="Only when the check passes. Renders run on this computer and land in the project's renders folder." />
      <Switch checked={s.automation.briefFile} onChange={(briefFile) => save({ briefFile })} label="Write a standard brief when a video is created" hint={`Saves studio/BRIEF.md from the New video form: ${s.businessTools ? 'client, canvas, deadline, price, brief' : 'canvas, deadline, brief'}, style and brand.`} />
      <Switch checked={s.automation.reminders} onChange={(reminders) => save({ reminders })} label={s.businessTools ? 'Remind me about deadlines, invoices and follow-ups' : 'Remind me about deadlines'} hint={s.businessTools ? 'Shown on Home, and as a desktop notification when daily reminders are on.' : 'As a desktop notification when daily reminders are on.'} />
      <div className="grid grid-cols-2 gap-4 pt-1" data-testid="automation-policy">
        <div>
          <h3 className="label mb-1.5">Always on</h3>
          <ul className="flex flex-col gap-1 text-xs text-fg-2">{ALWAYS_ON.map((t) => <li key={t} className="flex gap-1.5"><CircleCheck size={12} className="mt-0.5 shrink-0 text-ok" />{t}</li>)}</ul>
        </div>
        <div>
          <h3 className="label mb-1.5">Always left to you</h3>
          <dl className="flex flex-col gap-1 text-xs">{alwaysAsks(s.businessTools).map(([k, v]) => <div key={k}><dt className="inline font-medium">{k}. </dt><dd className="inline text-fg-2">{v}</dd></div>)}</dl>
        </div>
      </div>
    </Group>
  )
}

function Shortcuts() {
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
  const rows = (scope: 'global' | 'editor') => SHORTCUTS.filter((s) => s.scope === scope).map((s) => {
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
    <Group title="Keyboard shortcuts">
      <p className="text-xs text-fg-3">Click a shortcut, then press the new keys. Esc cancels. Shortcuts that work everywhere need Ctrl or Alt; plain keys in the editor are ignored while you type.</p>
      <div><h3 className="label mb-1">Anywhere</h3><ul>{rows('global')}</ul></div>
      <div><h3 className="label mb-1">Editor</h3><ul>{rows('editor')}</ul></div>
      <div><Button disabled={!Object.keys(overrides).length} onClick={() => { save({}); setProblem(null) }}>Reset all shortcuts</Button></div>
    </Group>
  )
}

function Backups() {
  const business = useBusiness()
  const keep = useApp((st) => st.settings!.backupKeep)
  const [info, setInfo] = useState<{ count: number; latest: string | null; dir: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void api('app.backups').then(setInfo, () => setInfo(null)) }, [])
  return (
    <Group title="Backups">
      <p className="text-xs text-fg-3">The database ({business ? 'projects list, conversations, clients, finances' : 'projects list, conversations, styles'}) is backed up when Made Studio starts, once a day. Your projects folder holds footage and compositions; back it up separately.</p>
      <Field label="Backups to keep"><Select label="Backups to keep" value={String(keep)} onChange={(v) => void useApp.getState().saveSettings({ backupKeep: Number(v) })} options={[3, 7, 14, 30, 90].map((n) => ({ value: String(n), label: `${n}` }))} /></Field>
      {info && <p className="tnum text-xs text-fg-2" role="status">{info.count ? `${info.count} kept · latest ${new Date(info.latest!).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'No backups yet'}</p>}
      <div className="flex gap-2">
        <Button busy={busy} onClick={async () => { setBusy(true); const next = await attempt(() => api('app.backupNow'), 'Backup failed'); setBusy(false); if (next) { setInfo(next); toast.success('Database backed up') } }}>Back up now</Button>
        {info && <Button icon={FolderOpen} onClick={() => void attempt(() => api('shell.openPath', { path: info.dir }))}>Open backups folder</Button>}
      </div>
    </Group>
  )
}

/** Space used, a tidy to the Recycle Bin, and archived projects (W4). */
function Storage() {
  const business = useBusiness()
  const [usage, setUsage] = useState<StorageUsage | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const [archives, setArchives] = useState<ArchiveInfo[] | null>(null)
  const [tidyOpen, setTidyOpen] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)
  const loadArchives = () => void api('storage.archives').then(setArchives, () => setArchives([]))
  useEffect(loadArchives, [])
  const measure = async () => { setMeasuring(true); const u = await attempt(() => api('storage.usage'), 'Could not measure'); setMeasuring(false); if (u) setUsage(u) }
  const cell = 'tnum text-right text-fg-3'
  return (
    <Group title="Storage">
      <p className="text-xs text-fg-3">How much space projects and caches take on this computer. Tidying moves things to the Recycle Bin; nothing is deleted outright.</p>
      <div className="flex gap-2">
        <Button busy={measuring} onClick={() => void measure()}>{usage ? 'Measure again' : 'Measure'}</Button>
        <Button icon={Trash2} onClick={() => setTidyOpen(true)}>Tidy…</Button>
      </div>
      {usage && (
        <div data-testid="storage-usage" className="flex flex-col gap-2 text-xs">
          <p className="tnum" role="status"><span className="font-medium">{formatBytes(usage.total)}</span> <span className="text-fg-3">in total</span></p>
          <table className="w-full">
            <thead><tr className="text-2xs text-fg-3"><th className="text-left font-normal">Project</th>{['Footage', 'Renders', 'Logs', 'History', 'Total'].map((h) => <th key={h} className="w-16 text-right font-normal">{h}</th>)}</tr></thead>
            <tbody>
              {usage.projects.slice(0, 12).map((p) => (
                <tr key={p.id} className="h-6"><td className="max-w-0 truncate pr-2">{p.name}</td><td className={cell}>{formatBytes(p.footage)}</td><td className={cell}>{formatBytes(p.renders)}</td><td className={cell}>{formatBytes(p.logs)}</td><td className={cell}>{formatBytes(p.history)}</td><td className="tnum text-right">{formatBytes(p.total)}</td></tr>
              ))}
              {usage.caches.map((c) => <tr key={c.label} className="h-6 text-fg-3"><td colSpan={5}>{c.label}</td><td className="tnum text-right">{formatBytes(c.size)}</td></tr>)}
            </tbody>
          </table>
          {usage.projects.length > 12 && <p className="text-2xs text-fg-3">and {usage.projects.length - 12} smaller projects</p>}
        </div>
      )}
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium">Archived projects</h3>
        {archives && !archives.length && <p className="text-xs text-fg-3">None yet. Delivered projects can be archived to a zip from their menu on Projects.</p>}
        {!!archives?.length && (
          <ul className="divide-y divide-line rounded-md border border-line" data-testid="archive-list">
            {archives.map((a) => (
              <li key={a.path} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{a.name}</span>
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
        {archives && <div><Button size="sm" variant="ghost" icon={FolderOpen} onClick={() => void attempt(() => api('shell.openPath', { path: useApp.getState().settings!.archiveDir }), 'The archive folder does not exist yet')}>Open archive folder</Button></div>}
      </div>
      <TidyDialog open={tidyOpen} onClose={() => setTidyOpen(false)} onDone={() => { if (usage) void measure() }} />
    </Group>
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
function Bin() {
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
    <Group title="Bin">
      <p className="text-xs text-fg-3">{business ? `Deleted clients, invoices, proposals and other business records stay here for ${BIN_DAYS} days, out of every list and figure. Restore puts them back as they were, payment links included.` : `Deleted styles stay here for ${BIN_DAYS} days. Restore puts them back as they were.`}</p>
      {items === null ? null : !items.length ? <p className="text-xs text-fg-3" role="status">The bin is empty.</p> : (
        <ul className="divide-y divide-line rounded-md border border-line" data-testid="bin-list">
          {items.map((e) => (
            <li key={`${e.kind}-${e.id}`} className="flex items-center gap-3 px-3 py-2 text-xs">
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={e.label}>{e.label}</span>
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
    </Group>
  )
}

/** Jump list beside the settings, with a filter that hides sections that do not mention the words typed. */
function SettingsIndex({ root }: { root: React.RefObject<HTMLDivElement | null> }) {
  const business = useBusiness()
  const [sections, setSections] = useState<string[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    const el = root.current
    if (!el) return
    const all = [...el.querySelectorAll<HTMLElement>('[data-settings-section]')]
    setSections(all.map((n) => n.dataset.settingsSection!))
    const scroller = el.closest('.overflow-auto')
    // The current section is the last one whose top has passed the top of the view.
    const update = () => {
      const top = (scroller?.getBoundingClientRect().top ?? 0) + 24
      const passed = all.filter((n) => !n.hidden && n.getBoundingClientRect().top <= top)
      setActive((passed.at(-1) ?? all.find((n) => !n.hidden))?.dataset.settingsSection ?? null)
    }
    update()
    scroller?.addEventListener('scroll', update, { passive: true })
    return () => scroller?.removeEventListener('scroll', update)
  }, [root, business])
  const [matches, setMatches] = useState<string[] | null>(null)
  useEffect(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const hits: string[] = []
    for (const n of root.current?.querySelectorAll<HTMLElement>('[data-settings-section]') ?? []) {
      const text = n.textContent!.toLowerCase()
      n.hidden = !words.every((w) => text.includes(w))
      if (!n.hidden) hits.push(n.dataset.settingsSection!)
    }
    setMatches(words.length ? hits : null)
  }, [query, root, business])
  const shown = (title: string) => !matches || matches.includes(title)
  return (
    <nav aria-label="Settings sections" className="sticky top-0 hidden w-52 shrink-0 flex-col gap-0.5 self-start p-4 xl:flex">
      <Input type="search" aria-label="Find a setting" placeholder="Find a setting" value={query} onChange={(e) => setQuery(e.target.value)} className="mb-2" />
      {sections.filter(shown).map((t) => (
        <button key={t} type="button" aria-current={active === t ? 'true' : undefined}
          onClick={() => document.getElementById(slug(t))?.scrollIntoView({ block: 'start' })}
          className={cx('h-7 truncate rounded-sm px-2 text-left text-xs', active === t ? 'bg-hover text-fg' : 'text-fg-3 hover:bg-hover hover:text-fg')}>{t}</button>
      ))}
      {matches?.length === 0 && <p className="px-2 text-2xs text-fg-3">No setting mentions that.</p>}
    </nav>
  )
}

export function SettingsPage() {
  const body = useRef<HTMLDivElement>(null)
  const { settings, agents, saveSettings } = useApp()
  const [info, setInfo] = useState<{ version: string; hyperframes: string; electron: string; dataDir: string } | null>(null)
  useEffect(() => { void api('app.info').then(setInfo) }, [])
  const s = settings!
  const editors = useApp((st) => st.editors)

  return (
    <Page title="Settings" bare>
      <div className="flex">
      <div ref={body} className="min-w-0 flex-1">
      <Group title="Studio">
        <Saved name="businessName" label="Your name or studio" hint="Shown on delivery notes and review pages." />
        <Switch checked={s.businessTools} onChange={(businessTools) => saveSettings({ businessTools })} label="Business tools" hint="Clients, leads, proposals, invoices and money." />
      </Group>
      <Group title="Appearance">
        <div className="flex items-center justify-between"><span>Theme</span><Segmented label="Theme" value={s.theme} onChange={(theme) => saveSettings({ theme })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /></div>
        <div className="flex items-center justify-between"><span>Accent colour</span><Segmented label="Accent colour" value={s.accent} onChange={(accent) => saveSettings({ accent })}
          options={(['amber', 'azure', 'jade', 'coral', 'steel'] as const).map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} /></div>
      </Group>
      <Automation />
      <Group title="Notifications">
        <Switch checked={s.notifications} onChange={(notifications) => saveSettings({ notifications })} label="When a render finishes" />
        <Switch checked={s.notifyAgents} onChange={(notifyAgents) => saveSettings({ notifyAgents })} label="When an editor finishes while Made Studio is in the background" />
        <Switch checked={s.notifyReminders} onChange={(notifyReminders) => saveSettings({ notifyReminders })} label="Daily reminders" hint={`${s.businessTools ? 'Deadlines, unpaid invoices and follow-ups' : 'Deadlines'} that are due today or overdue. Each is shown once a day.`} />
      </Group>
      <Group title="Folders">
        <Saved name="projectsRoot" label="Projects folder" folder hint="New projects are created here. Existing projects stay where they are." />
        <Saved name="exportsDir" label="Export folder" folder hint="Delivery folders are created here." />
        <Saved name="archiveDir" label="Archive folder" folder hint="Projects archived to a zip go here. Restore them from Storage." />
        <Saved name="libraryDir" label="Asset library folder" folder hint="One library for every project, filed by type (Fonts, Music, Sound effects…). Files you put here in File Explorer show up in Assets." />
        <Switch checked={s.linkLargeMedia} onChange={(linkLargeMedia) => saveSettings({ linkLargeMedia })} label="Hard-link large media instead of copying" hint="Files over 200 MB on the same drive take no extra space, but editing the original also changes the project copy." />
      </Group>
      <Group title="Editors">
        <p className="text-xs text-fg-3">An editor is one Claude or ChatGPT account. Add one per account; each keeps its own sign-in, so several accounts are signed in at once and can edit different projects at the same time. You choose the editor when you start an edit. <button type="button" className="text-accent hover:underline" onClick={() => useApp.getState().go('editors')}>See each editor's usage limits</button>.</p>
        <EditorsManager />
        <Field label="Default editor for new videos">
          <Select label="Default editor" value={s.defaultEditor || (editors?.[0]?.id ?? MANUAL)} onChange={(defaultEditor) => saveSettings({ defaultEditor })}
            options={[...(editors ?? []).map((e) => ({ value: e.id, label: `${e.name} · ${PROVIDER_LABEL[e.provider]}` })), { value: MANUAL, label: 'Manual handoff' }]} />
        </Field>
      </Group>
      <Group title="House style">
        <p className="text-xs text-fg-3">Your own skills, from the skills folder Claude Code uses. Turned-on skills are copied into each project before an edit, and editors follow them over the generic quality bar whenever the video is the kind a skill describes. Skills written for HyperFrames start turned on.</p>
        <HouseSkills />
      </Group>
      <Group title="Agent tools">
        {agents.filter((a) => a.id !== 'manual').map((a) => (
          <p key={a.id} className="text-xs text-fg-3"><span className="text-fg">{a.label}:</span> <span className={a.available ? 'text-ok' : 'text-warn'}>{a.detail}</span></p>
        ))}
        <Saved name="claudePath" label="Claude Code path" hint="Leave empty to find it on PATH." />
        <Saved name="codexPath" label="Codex path" hint="Leave empty to find it automatically." />
        <p className="text-xs text-fg-3">API keys are never used or stored. Editors run the official Claude Code and Codex tools with their own plan sign-ins; Made Studio never sees passwords or tokens.</p>
        <Switch checked={s.consent.claude} onChange={(claude) => saveSettings({ consent: { ...s.consent, claude } })} label="Allow project content to be sent to Anthropic" />
        <Switch checked={s.consent.codex} onChange={(codex) => saveSettings({ consent: { ...s.consent, codex } })} label="Allow project content to be sent to OpenAI" />
      </Group>
      <Group title="Video defaults">
        <div className="grid grid-cols-3 gap-3">
          <Field label="Format"><Select label="Default format" value={s.defaultFormat} onChange={(defaultFormat) => saveSettings({ defaultFormat })} options={(Object.keys(FORMATS) as FormatId[]).map((id) => ({ value: id, label: FORMATS[id].label }))} /></Field>
          <Saved name="defaultFps" label="Frame rate" type="number" />
          <Saved name="defaultDuration" label="Length (s)" type="number" />
        </div>
      </Group>
      <Group title="Rendering">
        <Field label="Default quality"><Select label="Default quality" value={s.renderQuality} onChange={(renderQuality) => saveSettings({ renderQuality })} options={[{ value: 'draft', label: 'Draft (fast)' }, { value: 'looks', label: 'Review (looks)' }, { value: 'delivery', label: 'Delivery (best)' }]} /></Field>
        <Switch checked={s.renderGpu} onChange={(renderGpu) => saveSettings({ renderGpu })} label="GPU video encoding by default" hint="Uses NVENC for the encode step only. Frame capture already uses the browser GPU where it can. CPU encoding usually looks slightly better at the same size." />
        <Field label="Renders at once" hint="One keeps the computer responsive. Two share the processor."><Select label="Renders at once" value={String(s.renderConcurrency)} onChange={(v) => saveSettings({ renderConcurrency: Number(v) })} options={[{ value: '1', label: '1' }, { value: '2', label: '2' }]} /></Field>
      </Group>
      {s.businessTools && <Group title="Business">
        <Saved name="businessEmail" label="Business email" hint="Used only in drafts you review." />
        <Saved name="businessWebsite" label="Website" hint="Editors may mention it in drafted replies. Made Studio never changes your website." />
        <Saved name="businessAddress" label="Address" rows={3} hint="Printed at the top of invoice PDFs." />
        <Saved name="paymentDetails" label="Payment details" rows={3} hint="How clients pay you, for example bank details or a payment link. Printed only on unpaid invoices. Stored on this computer." />
        <Saved name="invoiceFooter" label="Invoice footer" rows={2} hint="For example payment terms. Leave empty for “Thank you for your business.”" />
        <Saved name="decemberProfitTarget" label="December 2026 profit target (£)" type="number" />
        <Saved name="monthlyProfitGoal" label="Monthly profit goal (£)" type="number" hint="For every other month. 0 means no goal." />
        <Saved name="monthlyRevenueGoal" label="Monthly revenue goal (£)" type="number" hint="Money received in a month. 0 means no goal." />
        <Saved name="weeklyHours" label="Hours a week for client work" type="number" hint="The capacity view on Home and Finances, and the warning before you take a job." />
        <Saved name="defaultJobHours" label="Hours a new kind of job takes" type="number" hint="Used until three jobs of that kind have been measured from your logged time." />
      </Group>}
      <Storage />
      <Bin />
      <Health />
      <Group title="About">
        {info && <dl className="selectable grid grid-cols-[160px_1fr] gap-y-1 text-xs">
          {[['Made Studio', info.version], ['HyperFrames', info.hyperframes], ['Electron', info.electron], ['Data, logs and backups', info.dataDir]].map(([k, v]) => <div key={k} className="contents"><dt className="text-fg-3">{k}</dt><dd className="break-all">{v}</dd></div>)}
        </dl>}
        <div className="flex gap-2">{info && <Button icon={FolderOpen} onClick={() => void attempt(() => api('shell.openPath', { path: info.dataDir }))}>Open data folder</Button>}</div>
      </Group>
      <Shortcuts />
      <Backups />
      </div>
      <SettingsIndex root={body} />
      </div>
    </Page>
  )
}
