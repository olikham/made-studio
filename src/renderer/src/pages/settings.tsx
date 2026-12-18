/** Settings: five pictures, each opening its own few switches. The rarer places sit behind Advanced. */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Bot, Briefcase, DatabaseBackup, FolderOpen, HardDrive, HeartPulse, Info, Keyboard, Palette, Trash2, User, Wand2, Workflow, type LucideIcon } from 'lucide-react'
import { FORMATS, PROVIDER_LABEL, type FormatId, type Settings } from '@shared/types'
import { MANUAL } from '../editors'
import { api, attempt, cx, openSettings, useApp, useBusiness } from '../lib'
import { Button, Field, Input, Page, Quiet, Select, Switch, Tip } from '../ui'
import { Accounts } from './editors'
import { Backups, Bin, Card, Health, HouseSkills, Saved, Shortcuts, Storage } from './settings-places'

const save = (patch: Partial<Settings>) => void useApp.getState().saveSettings(patch)
const useSettings = () => useApp((s) => s.settings!)
const title = (word: string) => word[0].toUpperCase() + word.slice(1)

// ---- The places -------------------------------------------------------------------------------

function You() {
  const s = useSettings()
  return (
    <Card name="You">
      <Saved name="businessName" label="Your name or studio" hint="Shown on delivery notes and review pages." />
      <h2 className="label -mb-1">Tell me when</h2>
      <Switch checked={s.notifications} onChange={(notifications) => save({ notifications })} label="An export finishes" />
      <Switch checked={s.notifyAgents} onChange={(notifyAgents) => save({ notifyAgents })} label="An edit finishes" hint="While Made Studio is in the background." />
      <Switch checked={s.notifyReminders} onChange={(notifyReminders) => save({ notifyReminders })} label="Something is due" hint={`${s.businessTools ? 'Deadlines, unpaid invoices and follow-ups' : 'Deadlines'} due today or overdue, once a day.`} />
      <hr className="border-line" />
      <Switch checked={s.businessTools} onChange={(businessTools) => save({ businessTools })} label="Business tools" hint="Clients, leads, proposals, invoices and money." />
      {s.businessTools && <div><Button icon={Briefcase} onClick={() => openSettings('Business')}>Business details</Button></div>}
    </Card>
  )
}

/** The app in miniature, in one theme or the other. */
function Mini({ light }: { light: boolean }) {
  const [ground, rail, near, far] = light ? ['0.95 0.004', '1 0', '0.86 0.01', '0.9 0.01'] : ['0.14 0.006', '0.22 0.008', '0.3 0.01', '0.25 0.01']
  const c = (lch: string) => ({ background: `oklch(${lch} 264)` })
  return (
    <span aria-hidden className="flex size-full gap-[4%] p-[6%]" style={c(ground)}>
      <span className="w-[9%] rounded-md" style={c(rail)} />
      <span className="flex flex-1 items-end gap-[4%]">{[{ background: 'var(--accent)' }, c(near), c(far)].map((style, i) => <span key={i} className="h-[62%] flex-1 rounded-md" style={style} />)}</span>
    </span>
  )
}
/** Chroma and hue of each accent, as in styles.css. */
const ACCENTS = { amber: '0.135 68', azure: '0.12 238', jade: '0.11 168', coral: '0.14 33', steel: '0.025 255' } as const

function Look() {
  const s = useSettings()
  return (
    <Card name="Look">
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-4">
        {(['dark', 'light'] as const).map((theme) => (
          <button key={theme} type="button" role="radio" aria-checked={s.theme === theme} onClick={() => save({ theme })} className="group flex flex-col gap-2.5 rounded-xl text-left outline-offset-4">
            <span className={cx('block aspect-video w-full overflow-hidden rounded-xl transition-shadow duration-200', s.theme === theme ? 'shadow-[0_0_0_2px_var(--accent),0_0_40px_-8px_var(--accent)]' : 'shadow-[0_0_0_1px_var(--line-strong)]')}><Mini light={theme === 'light'} /></span>
            <span className={s.theme === theme ? 'text-fg' : 'text-fg-3 group-hover:text-fg'}>{title(theme)}</span>
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Accent colour" className="flex gap-4 p-1">
        {(Object.keys(ACCENTS) as (keyof typeof ACCENTS)[]).map((accent) => (
          <Tip key={accent} label={title(accent)}>
            <button type="button" role="radio" aria-checked={s.accent === accent} aria-label={title(accent)} onClick={() => save({ accent })}
              className={cx('size-9 rounded-full transition-[transform,box-shadow] duration-150 hover:scale-110', s.accent === accent && 'shadow-[0_0_0_3px_var(--panel),0_0_0_5px_var(--fg)]')} style={{ background: `oklch(0.74 ${ACCENTS[accent]})` }} />
          </Tip>
        ))}
      </div>
    </Card>
  )
}

function Ai() {
  const s = useSettings(), editors = useApp((st) => st.editors)
  return (
    <div className="flex flex-col gap-5">
      <Accounts />
      <Card name="AI">
        <Field label="New videos use">
          <Select label="Default editor" value={s.defaultEditor || (editors?.[0]?.id ?? MANUAL)} onChange={(defaultEditor) => save({ defaultEditor })}
            options={[...(editors ?? []).map((e) => ({ value: e.id, label: `${e.name} · ${PROVIDER_LABEL[e.provider]}` })), { value: MANUAL, label: 'Manual handoff' }]} />
        </Field>
        <Switch checked={s.consent.claude} onChange={(claude) => save({ consent: { ...s.consent, claude } })} label="Allow project content to be sent to Anthropic" hint="Only when you start an edit or ask for something." />
        <Switch checked={s.consent.codex} onChange={(codex) => save({ consent: { ...s.consent, codex } })} label="Allow project content to be sent to OpenAI" hint="Only when you start an edit or ask for something." />
      </Card>
    </div>
  )
}

function Export() {
  const s = useSettings()
  return (
    <Card name="Export">
      <Saved name="exportsDir" label="Export folder" folder hint="Delivery folders are made here." />
      <Field label="Quality"><Select label="Default quality" value={s.renderQuality} onChange={(renderQuality) => save({ renderQuality })} options={[{ value: 'draft', label: 'Draft' }, { value: 'looks', label: 'Review' }, { value: 'delivery', label: 'Best' }]} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Format"><Select label="Default format" value={s.defaultFormat} onChange={(defaultFormat) => save({ defaultFormat })} options={(Object.keys(FORMATS) as FormatId[]).map((id) => ({ value: id, label: FORMATS[id].label }))} /></Field>
        <Saved name="defaultFps" label="Frame rate" type="number" />
        <Saved name="defaultDuration" label="Seconds" type="number" />
      </div>
      <Switch checked={s.renderGpu} onChange={(renderGpu) => save({ renderGpu })} label="Use the graphics card" hint="Quicker. Files usually look slightly better at the same size without it." />
      <Switch checked={s.renderConcurrency > 1} onChange={(two) => save({ renderConcurrency: two ? 2 : 1 })} label="Two at once" hint="They share the processor. One at a time keeps the computer responsive." />
    </Card>
  )
}

const Business = () => (
  <Card name="Business">
    <Saved name="businessEmail" label="Business email" hint="Used only in drafts you review." />
    <Saved name="businessWebsite" label="Website" hint="Editors may mention it in drafted replies. Made Studio never changes your website." />
    <Saved name="businessAddress" label="Address" rows={3} hint="Printed at the top of invoice PDFs." />
    <Saved name="paymentDetails" label="Payment details" rows={3} hint="How clients pay you. Printed only on unpaid invoices, and kept on this computer." />
    <Saved name="invoiceFooter" label="Invoice footer" rows={2} hint="For example payment terms. Leave empty for “Thank you for your business.”" />
    <div className="grid grid-cols-3 items-end gap-3">
      <Saved name="decemberProfitTarget" label="December 2026 profit target (£)" type="number" />
      <Saved name="monthlyProfitGoal" label="Monthly profit goal (£)" type="number" hint="For every other month. 0 means no goal." />
      <Saved name="monthlyRevenueGoal" label="Monthly revenue goal (£)" type="number" hint="Money received in a month. 0 means no goal." />
    </div>
    <div className="grid grid-cols-2 items-end gap-3">
      <Saved name="weeklyHours" label="Hours a week for client work" type="number" hint="For the weeks on Home and in Finances, and the warning before you take a job." />
      <Saved name="defaultJobHours" label="Hours a new kind of job takes" type="number" hint="Used until three jobs of that kind have been measured from your logged time." />
    </div>
  </Card>
)

function Automation() {
  const { automation: a, businessTools } = useSettings()
  const set = (patch: Partial<Settings['automation']>) => save({ automation: { ...a, ...patch } })
  return (
    <Card name="Automation">
      <Switch checked={a.checkAfterEdit} onChange={(checkAfterEdit) => set({ checkAfterEdit })} label="Check the video after each edit" hint="The result shows in the conversation." />
      <Switch checked={a.reviewRound} onChange={(reviewRound) => set({ reviewRound })} label="Send a fix round when an editor skips its review" hint="Made Studio always takes the review frames after an edit. When the editor did not look at its own, they are sent back once to fix." />
      <Switch checked={a.draftRender} onChange={(draftRender) => set({ draftRender })} label="Make a draft export after each edit" hint="Only when the check passes. It is made on this computer." />
      <Switch checked={a.briefFile} onChange={(briefFile) => set({ briefFile })} label="Write a brief for each new video" hint="Saved with the project as studio/BRIEF.md." />
      <Switch checked={a.reminders} onChange={(reminders) => set({ reminders })} label={businessTools ? 'Remind me about deadlines, invoices and follow-ups' : 'Remind me about deadlines'} hint={businessTools ? 'Shown on Home, and as a desktop notification when those are on.' : 'As a desktop notification.'} />
    </Card>
  )
}

function Folders() {
  const s = useSettings()
  return (
    <Card name="Folders">
      <Saved name="projectsRoot" label="Projects" folder hint="New projects are made here. Existing ones stay where they are." />
      <Saved name="libraryDir" label="Media" folder hint="One library for every project. Files you put here yourself show up in Media." />
      <Saved name="archiveDir" label="Archive" folder hint="Projects archived to a zip go here. Restore them from Storage." />
      <Switch checked={s.linkLargeMedia} onChange={(linkLargeMedia) => save({ linkLargeMedia })} label="Link large files instead of copying" hint="Files over 200 MB on the same drive take no extra space, but changing the original also changes the project’s." />
    </Card>
  )
}

function Tools() {
  const agents = useApp((s) => s.agents)
  return (
    <Card name="Tools">
      {agents.filter((a) => a.id !== 'manual').map((a) => <p key={a.id} className="flex items-baseline gap-2 text-xs"><span>{a.label}</span><span className={a.available ? 'text-ok' : 'text-warn'}>{a.detail}</span></p>)}
      <Saved name="claudePath" label="Claude Code path" hint="Leave empty to find it automatically." />
      <Saved name="codexPath" label="Codex path" hint="Leave empty to find it automatically." />
    </Card>
  )
}

function About() {
  const [info, setInfo] = useState<{ version: string; hyperframes: string; electron: string; dataDir: string } | null>(null)
  useEffect(() => { void api('app.info').then(setInfo) }, [])
  return (
    <Card name="About">
      {info && <>
        <dl className="selectable grid grid-cols-[160px_1fr] gap-y-1.5 text-xs">
          {[['Made Studio', info.version], ['HyperFrames', info.hyperframes], ['Electron', info.electron], ['Your data', info.dataDir]].map(([k, v]) => <div key={k} className="contents"><dt className="text-fg-3">{k}</dt><dd data-own className="break-all">{v}</dd></div>)}
        </dl>
        <div><Button icon={FolderOpen} onClick={() => void attempt(() => api('shell.openPath', { path: info.dataDir }))}>Open data folder</Button></div>
      </>}
    </Card>
  )
}

// ---- The five pictures ------------------------------------------------------------------------

function Initial() {
  const name = useApp((s) => s.settings?.businessName.trim())
  return <span className="art bg-[#e2653c] text-[#fbf3e8]">{name ? <span data-own className="font-display text-[clamp(80px,11vw,170px)] leading-none">{name[0]}</span> : <User strokeWidth={1.1} className="size-[46%]" />}</span>
}
const order = (i: number) => ({ '--n': i }) as CSSProperties
const FRAMES = [['42%', 9 / 16, '-34% -6%', '#1b1a17'], ['62%', 16 / 9, '16% 42%', '#e2653c'], ['34%', 1, '58% -46%', '#fbf3e8']] as const
const ART: Record<string, ReactNode> = {
  You: <Initial />,
  Look: (
    <span className="art bg-[#12130f]">
      <span className="absolute inset-0 bg-[#f0ede4] [clip-path:polygon(100%_0,100%_100%,0_100%)]" />
      <span className="relative flex gap-2.5">{Object.values(ACCENTS).slice(0, 4).map((c, i) => <span key={c} className="art-word size-[clamp(18px,2.1vw,34px)] rounded-full" style={{ background: `oklch(0.74 ${c})`, ...order(i) }} />)}</span>
    </span>
  ),
  AI: (
    <span className="art bg-[#1a3d31]">
      <svg viewBox="0 0 100 100" className="w-[64%] -rotate-90" fill="none" strokeLinecap="round" strokeWidth="7" stroke="#e9f1dc">
        <circle cx="50" cy="50" r="42" strokeOpacity=".16" /><circle className="art-arc" cx="50" cy="50" r="42" stroke="#f2c54b" pathLength="100" strokeDasharray="72 100" />
        <circle cx="50" cy="50" r="27" strokeOpacity=".16" /><circle className="art-arc" cx="50" cy="50" r="27" pathLength="100" strokeDasharray="46 100" />
      </svg>
    </span>
  ),
  Export: (
    <span className="art bg-[#f2c54b]">
      {FRAMES.map(([width, ratio, at, colour], i) => <span key={at} className="absolute" style={{ width, translate: at }}><span className="art-word block w-full rounded-lg shadow-[0_14px_30px_-14px_#0008]" style={{ display: 'block', aspectRatio: ratio, background: colour, ...order(i) }} /></span>)}
    </span>
  ),
  Advanced: (
    <span className="art flex-col gap-[11%] bg-[#22304a]">
      {[70, 28, 55].map((at) => (
        <span key={at} className="relative h-1.5 w-[58%] rounded-full bg-[#c9d6e2]/25">
          <span className="absolute inset-y-0 left-0 rounded-full bg-[#c9d6e2]" style={{ width: `${at}%` }} />
          <span className="absolute top-1/2 size-[clamp(14px,1.6vw,24px)] -translate-1/2 rounded-full bg-[#f0ede4]" style={{ left: `${at}%` }} />
        </span>
      ))}
    </span>
  )
}

interface Place { id: string; icon: LucideIcon; body: ReactNode; /** Words someone might look for, beyond the place's own name. */ find: string; /** What it sits behind, when it is not one of the five. */ within?: string }
const PLACES: Place[] = [
  { id: 'You', icon: User, body: <You />, find: 'name studio notifications tell finishes reminders due deadlines business tools clients leads' },
  { id: 'Look', icon: Palette, body: <Look />, find: 'appearance theme dark light accent colour color' },
  { id: 'AI', icon: Bot, body: <Ai />, find: 'editors accounts sign in claude chatgpt codex anthropic openai usage limits allowance consent privacy default' },
  { id: 'Export', icon: FolderOpen, body: <Export />, find: 'render rendering quality format frame rate fps seconds length gpu graphics card folder draft delivery two at once' },
  { id: 'Advanced', icon: Workflow, body: null, find: '' },
  { id: 'Business', within: 'You', icon: Briefcase, body: <Business />, find: 'email website address payment details invoice footer profit target revenue goal hours money clients' },
  { id: 'Automation', within: 'Advanced', icon: Workflow, body: <Automation />, find: 'check after edit fix review round draft brief reminders deadlines' },
  { id: 'Folders', within: 'Advanced', icon: FolderOpen, body: <Folders />, find: 'projects media library archive link large files copy' },
  { id: 'Skills', within: 'Advanced', icon: Wand2, body: <Card name="Skills"><HouseSkills /></Card>, find: 'house style taste claude' },
  { id: 'Tools', within: 'Advanced', icon: Bot, body: <Tools />, find: 'claude code codex path agent version' },
  { id: 'Shortcuts', within: 'Advanced', icon: Keyboard, body: <Shortcuts />, find: 'keyboard keys' },
  { id: 'Storage', within: 'Advanced', icon: HardDrive, body: <Storage />, find: 'space disk tidy clean archived projects restore' },
  { id: 'Backups', within: 'Advanced', icon: DatabaseBackup, body: <Backups />, find: 'database copy keep' },
  { id: 'Bin', within: 'Advanced', icon: Trash2, body: <Bin />, find: 'deleted restore recycle' },
  { id: 'Health', within: 'Advanced', icon: HeartPulse, body: <Health />, find: 'system check problems ffmpeg' },
  { id: 'About', within: 'Advanced', icon: Info, body: <About />, find: 'version data logs folder' }
]

const open = (id: string) => useApp.setState({ settingsAt: id })
const Wall = ({ places }: { places: Place[] }) => (
  <ul aria-label="Settings sections" className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
    {places.map(({ id, icon: Icon }, i) => (
      <li key={id} className="rise-in" style={{ '--i': i } as CSSProperties}>
        <button type="button" onClick={() => open(id)} className="lit-hover glass group flex aspect-[5/4] w-full flex-col items-center justify-center gap-3 rounded-2xl text-fg-2 hover:text-fg">
          <Icon size={26} strokeWidth={1.4} className="text-accent transition-transform duration-300 ease-out-strong group-hover:-translate-y-0.5 group-hover:scale-110" />{id}
        </button>
      </li>
    ))}
  </ul>
)

export function SettingsPage() {
  const at = useApp((s) => s.settingsAt), business = useBusiness()
  const [query, setQuery] = useState('')
  const places = PLACES.filter((p) => business || p.id !== 'Business'), place = places.find((p) => p.id === at)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = words.length ? places.filter((p) => p.body && words.every((w) => `${p.id} ${p.find}`.toLowerCase().includes(w))) : null
  // Opening a place ends the search that led to it.
  useEffect(() => setQuery(''), [at])
  return (
    <Page title={place?.id ?? 'Settings'} bare onBack={place ? () => open(place.within ?? '') : undefined}
      actions={!place?.body && <Input type="search" aria-label="Find a setting" placeholder="Find" className="!h-9 w-52 !rounded-full !px-4" value={query} onChange={(e) => setQuery(e.target.value)} />}>
      <Quiet value={true}>
        <div key={at} className="px-8 pt-1 pb-10">
          {found ? (found.length ? <Wall places={found} /> : <p role="status" className="text-fg-3">Nothing found</p>)
            : place?.body ?? (place ? <Wall places={places.filter((p) => p.within === place.id)} /> : (
              <ul aria-label="Settings sections" className="flex flex-wrap gap-5">
                {places.filter((p) => !p.within).map((p, i) => (
                  <li key={p.id} className="rise-in max-w-[300px] min-w-[150px] flex-1" style={{ '--i': i * 1.4 } as CSSProperties}>
                    <button type="button" onClick={() => open(p.id)} className="group flex w-full flex-col gap-3.5 rounded-2xl text-left outline-offset-4">
                      <span className="lit-hover relative block aspect-[3/4] w-full rounded-2xl shadow-[0_30px_70px_-40px_oklch(0_0_0/80%)]"><span aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit]">{ART[p.id]}</span></span>
                      <span className="text-[17px] font-medium text-fg-2 transition-colors duration-150 group-hover:text-fg">{p.id}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}
        </div>
      </Quiet>
    </Page>
  )
}
