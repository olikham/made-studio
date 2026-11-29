import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, CircleX, FolderOpen, RotateCcw } from 'lucide-react'
import { FORMATS, type FormatId, type HealthCheck, type Settings } from '@shared/types'
import { api, attempt, cx, useApp } from '../lib'
import { Button, Field, Input, Page, Segmented, Select, Switch } from '../ui'

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid grid-cols-[180px_minmax(0,560px)] gap-6 border-b border-line px-6 py-5">
    <h2 className="font-semibold">{title}</h2>
    <div className="flex flex-col gap-3">{children}</div>
  </section>
)

/** Text and number settings save when the field loses focus. */
function Saved({ name, label, hint, type = 'text', folder }: { name: keyof Settings; label: string; hint?: string; type?: 'text' | 'number'; folder?: boolean }) {
  const value = String(useApp((s) => s.settings![name]))
  const save = (next: string) => { if (next !== value) void useApp.getState().saveSettings({ [name]: type === 'number' ? Number(next) : next }) }
  return (
    <Field label={label} hint={hint}>
      <span className="flex gap-2">
        <Input key={value} type={type} defaultValue={value} onBlur={(e) => save(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        {folder && <Button icon={FolderOpen} onClick={async () => { const dir = await api('dialog.folder', { title: label }); if (dir) save(dir) }}>Browse</Button>}
      </span>
    </Field>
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

export function SettingsPage() {
  const { settings, agents, saveSettings } = useApp()
  const [info, setInfo] = useState<{ version: string; hyperframes: string; electron: string; dataDir: string } | null>(null)
  useEffect(() => { void api('app.info').then(setInfo) }, [])
  const s = settings!
  const models = (id: 'claude' | 'codex') => agents.find((a) => a.id === id)?.models ?? []
  const efforts = ['low', 'medium', 'high', 'xhigh', 'max'].map((v) => ({ value: v, label: v }))

  return (
    <Page title="Settings">
      <Group title="Appearance">
        <div className="flex items-center justify-between"><span>Theme</span><Segmented label="Theme" value={s.theme} onChange={(theme) => saveSettings({ theme })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /></div>
        <div className="flex items-center justify-between"><span>Accent colour</span><Segmented label="Accent colour" value={s.accent} onChange={(accent) => saveSettings({ accent })}
          options={(['amber', 'azure', 'jade', 'coral', 'steel'] as const).map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} /></div>
        <Switch checked={s.notifications} onChange={(notifications) => saveSettings({ notifications })} label="Notify me when a render finishes" />
      </Group>
      <Group title="Folders">
        <Saved name="projectsRoot" label="Projects folder" folder hint="New projects are created here. Existing projects stay where they are." />
        <Saved name="exportsDir" label="Export folder" folder hint="Delivery folders are created here." />
        <Switch checked={s.linkLargeMedia} onChange={(linkLargeMedia) => saveSettings({ linkLargeMedia })} label="Hard-link large media instead of copying" hint="Files over 200 MB on the same drive take no extra space, but editing the original also changes the project copy." />
      </Group>
      <Group title="Agents">
        <Field label="Default agent"><Select label="Default agent" value={s.defaultAgent} onChange={(defaultAgent) => saveSettings({ defaultAgent })} options={[{ value: 'claude', label: 'Claude' }, { value: 'codex', label: 'Codex' }, { value: 'manual', label: 'Manual handoff' }]} /></Field>
        {agents.filter((a) => a.id !== 'manual').map((a) => (
          <p key={a.id} className="text-xs text-fg-3"><span className="text-fg">{a.label}:</span> <span className={a.available ? 'text-ok' : 'text-warn'}>{a.detail}</span></p>
        ))}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Claude model"><Select label="Claude model" value={s.claudeModel} onChange={(claudeModel) => saveSettings({ claudeModel })} options={models('claude').map((m) => ({ value: m.id, label: m.label }))} /></Field>
          <Field label="Claude effort"><Select label="Claude effort" value={s.claudeEffort} onChange={(claudeEffort) => saveSettings({ claudeEffort })} options={efforts} /></Field>
          <Field label="Codex model" hint="Unset: the first model Codex lists."><Select label="Codex model" value={s.codexModel} onChange={(codexModel) => saveSettings({ codexModel })} options={[{ value: '', label: 'First listed model' }, ...models('codex').map((m) => ({ value: m.id, label: m.label }))]} /></Field>
          <Field label="Codex reasoning"><Select label="Codex reasoning" value={s.codexEffort} onChange={(codexEffort) => saveSettings({ codexEffort })} options={efforts} /></Field>
        </div>
        <Saved name="claudePath" label="Claude Code path" hint="Leave empty to find it on PATH." />
        <Saved name="codexPath" label="Codex path" hint="Leave empty to find it automatically." />
        <p className="text-xs text-fg-3">API keys are never used or stored. Agents run through your Claude and ChatGPT sign-ins.</p>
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
      <Group title="Business">
        <Saved name="businessName" label="Business name" />
        <Saved name="decemberProfitTarget" label="December 2026 profit target (£)" type="number" />
      </Group>
      <Health />
      <Group title="About">
        {info && <dl className="selectable grid grid-cols-[160px_1fr] gap-y-1 text-xs">
          {[['Made Studio', info.version], ['HyperFrames', info.hyperframes], ['Electron', info.electron], ['Data, logs and backups', info.dataDir]].map(([k, v]) => <div key={k} className="contents"><dt className="text-fg-3">{k}</dt><dd className="break-all">{v}</dd></div>)}
        </dl>}
        <div className="flex gap-2">{info && <Button icon={FolderOpen} onClick={() => void attempt(() => api('shell.openPath', { path: info.dataDir }))}>Open data folder</Button>}</div>
        <p className="text-xs text-fg-3">The database is backed up once a day (seven kept). Back up your projects folder separately; it holds your footage.</p>
      </Group>
    </Page>
  )
}
