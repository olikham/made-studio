/**
 * Outreach: find realistic leads, qualify them, pick a play, write from concrete facts, follow up on a
 * cadence and turn a win into a client. Nothing is ever sent or contacted from here: the user does that.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ArrowRight, Check, Clapperboard, Copy, Download, FileText, Globe, MessageSquareReply, Plus, Radar, Search, Send, Sheet, Wand, Trash2, Trophy, Upload } from 'lucide-react'
import { sheetCsvUrl } from '@shared/sheets'
import { PROSPECT_LABELS, PROSPECT_STATUSES, type Contact, type Prospect, type ProspectStatus } from '@shared/business'
import {
  CADENCE, DEFAULT_PROFILE, PLAYS, PLAY_INFO, RED_FLAGS, SEGMENTS, SEGMENT_LABELS, SIGNALS, SIGNAL_LABELS, SIZES, SIZE_LABELS,
  WARMTH, WARMTH_HINTS, WARMTH_LABELS, FOLLOW_UP_NOTES, cadence, fitScore, leadSources, nextFollowUp, outreachStats,
  suggestPlay, templateMessage, todayQueue, type Fit, type LeadSuggestion, type OutreachProfile, type Signal
} from '@shared/outreach'
import { api, attempt, cx, money, useApp } from '../lib'
import { Button, Dialog, Empty, Field, IconButton, Input, Menu, Page, Segmented, Select, Spinner, Switch, Textarea, Tip } from '../ui'
import {
  ListRow, MasterDetail, NumberField, SaveState, Section, TextField,
  copy, shortDate, today, useAutosave, useRecords
} from './business-ui'
import { ActionEditor, useActionEditor } from '../editors'
import { openDialog } from './money'
import { checkMessage } from '@shared/growth'
import { CheckIns, GoalStrip, MessageCheck, RateCardSection, Working } from './growth-ui'
import { Proposals, proposalForLead, proposalsToChase } from './proposals'

const addDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const OPEN: ProspectStatus[] = ['research', 'ready', 'contacted', 'replied', 'call', 'proposal']
const TONE: Record<Fit['tone'], string> = { ok: 'bg-ok', accent: 'bg-accent', warn: 'bg-warn', bad: 'bg-bad' }
const subjectOf = (message: string) => message.split('\n')[0].replace(/^Subject:\s*/i, '').slice(0, 120)
type View = 'today' | 'pipeline' | 'proposals' | 'playbook'

/** The fit score as a number with a coloured dot and its word, so colour is never the only signal. */
export function FitBadge({ fit, compact }: { fit: Fit; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-2xs text-fg-2" data-fit={fit.score}>
      <span aria-hidden className={cx('size-1.5 rounded-full', TONE[fit.tone])} />
      <span className="tnum font-medium text-fg">{fit.score}</span>
      {!compact && <span className="text-fg-3">{fit.label}</span>}
    </span>
  )
}

/** A toggle chip for a set of options. */
function Chip({ on, onClick, children, danger }: { on: boolean; onClick: () => void; children: ReactNode; danger?: boolean }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cx('inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-2xs transition-colors duration-100',
        on ? (danger ? 'border-bad/40 bg-bad/10 text-bad' : 'border-accent/40 bg-accent-soft text-accent') : 'border-line text-fg-3 hover:border-line-strong hover:text-fg-2')}>
      {on && <Check size={11} strokeWidth={2.25} />}{children}
    </button>
  )
}

// ---------------------------------------------------------------- history

const DIRECTIONS = [{ value: 'out', label: 'I sent' }, { value: 'in', label: 'They said' }, { value: 'note', label: 'Note' }] as const

function History({ history, onChange }: { history: Contact[]; onChange: (h: Contact[]) => void }) {
  const [entry, setEntry] = useState<{ at: string; channel: string; summary: string; direction: Contact['direction'] }>({ at: today(), channel: 'Email', summary: '', direction: 'note' })
  return (
    <div>
      {[...history].reverse().map((h) => (
        <div key={h.id} className="flex items-start gap-3 border-b border-line py-1.5 text-xs" data-direction={h.direction}>
          <span className="tnum w-14 shrink-0 text-fg-3">{shortDate(h.at)}</span>
          <span className={cx('w-20 shrink-0', h.direction === 'in' ? 'text-accent' : 'text-fg-3')}>{h.direction === 'in' ? 'They replied' : h.direction === 'out' ? `Sent · ${h.channel}` : h.channel}</span>
          <span className="selectable min-w-0 flex-1 whitespace-pre-line line-clamp-3">{h.summary}</span>
          <IconButton label="Remove entry" icon={Trash2} onClick={() => onChange(history.filter((x) => x.id !== h.id))} />
        </div>
      ))}
      {!history.length && <p className="pb-2 text-xs text-fg-3">No contact yet.</p>}
      <form className="mt-2 flex items-center gap-1.5" onSubmit={(e) => {
        e.preventDefault()
        if (!entry.summary.trim()) return
        onChange([...history, { id: crypto.randomUUID(), ...entry, summary: entry.summary.trim() }])
        setEntry({ ...entry, summary: '' })
      }}>
        <Input type="date" aria-label="Contact date" className="!w-34" value={entry.at} onChange={(e) => setEntry({ ...entry, at: e.target.value })} />
        <Select label="Kind of entry" className="w-28" value={entry.direction} onChange={(direction) => setEntry({ ...entry, direction })} options={[...DIRECTIONS]} />
        <Select label="Channel" className="w-28" value={entry.channel} onChange={(channel) => setEntry({ ...entry, channel })}
          options={['Email', 'LinkedIn', 'Instagram', 'X', 'Call', 'Meeting', 'Other'].map((c) => ({ value: c, label: c }))} />
        <Input aria-label="What happened" placeholder="What happened" value={entry.summary} onChange={(e) => setEntry({ ...entry, summary: e.target.value })} />
        <Button type="submit" icon={Plus} disabled={!entry.summary.trim()}>Log</Button>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------- one lead

function Detail({ p, save, remove, onProposal }: { p: Prospect; save: (id: string, data: Prospect) => Promise<unknown>; remove: () => void; onProposal: (id: string) => void }) {
  const { draft, change, state, flush } = useAutosave(p, save)
  const { put } = useRecords('prospects')
  const settings = useApp((s) => s.settings)
  const proposals = useRecords('proposals').items ?? []
  const [busy, setBusy] = useState<'research' | 'draft' | 'won' | 'proposal' | null>(null)
  const [reply, setReply] = useState<string | null>(null)
  const [web, setWeb] = useState(true)
  const researcher = useActionEditor('research'), writer = useActionEditor('outreach')
  if (!draft) return null
  const fit = fitScore(draft)
  const c = cadence(draft)
  const suggested = suggestPlay(draft)
  const bind = <K extends keyof Prospect>(k: K) => ({ value: String(draft[k] ?? ''), onChange: (v: string) => change({ [k]: v } as Partial<Prospect>) })
  const toggle = (s: Signal) => change({ signals: draft.signals.includes(s) ? draft.signals.filter((x) => x !== s) : [...draft.signals, s] })

  const ask = async (kind: 'research' | 'draft') => {
    const editorId = await (kind === 'research' ? researcher : writer).start()
    if (!editorId) return
    await flush()
    setBusy(kind)
    const result = kind === 'research'
      ? await attempt(() => api('ai.research', { id: p.id, web, editorId }), 'Research did not finish')
      : await attempt(() => api('ai.outreach', { id: p.id, editorId }), 'The draft did not finish')
    setBusy(null)
    if (result) { put(result.record); toast.success(kind === 'research' ? `${result.editor} researched ${p.company}` : `${result.editor} drafted a message`) }
  }
  const sent = () => {
    const message = draft.draft.trim()
    const on = today()
    change({
      history: [...draft.history, { id: crypto.randomUUID(), at: on, channel: draft.email ? 'Email' : 'Other', summary: message, direction: 'out' }],
      status: ['research', 'ready'].includes(draft.status) ? 'contacted' : draft.status,
      followUp: c.stage === 'reply' ? addDays(2) : nextFollowUp(c.sent, on),
      draft: ''
    })
    const next = nextFollowUp(c.sent, on)
    toast.success('Logged as sent', { description: c.stage === 'reply' ? 'Check back in two days.' : next ? `Follow up on ${shortDate(next)}.` : 'That was the last follow-up.' })
  }
  const replied = () => {
    if (!reply?.trim()) return
    change({ history: [...draft.history, { id: crypto.randomUUID(), at: today(), channel: draft.email ? 'Email' : 'Other', summary: reply.trim(), direction: 'in' }], status: OPEN.indexOf(draft.status) < 3 ? 'replied' : draft.status, followUp: today() })
    setReply(null)
  }
  const win = async () => {
    await flush()
    setBusy('won')
    const result = await attempt(() => api('outreach.won', { id: p.id }), 'Could not mark it won')
    setBusy(null)
    if (!result) return
    put(result.prospect)
    window.dispatchEvent(new CustomEvent('studio:records', { detail: 'clients' }))
    toast.success(`${p.company} is now a client`, {
      action: { label: 'Start a video', onClick: () => useApp.setState({ clientChoice: result.clientId, newProject: true }) }
    })
  }
  const propose = async () => {
    await flush()
    setBusy('proposal')
    const made = await proposalForLead(draft, settings?.rateCard, proposals)
    setBusy(null)
    if (made) onProposal(made.id)
  }
  const proposal = proposals.find((x) => x.prospectId === p.id && x.status !== 'declined')
  const useTemplate = () => change({ draft: templateMessage(draft, settings?.outreach ?? DEFAULT_PROFILE, settings?.businessName ?? '') })

  return (
    <div data-testid="prospect-detail">
      <header className="flex items-center gap-3 border-b border-line px-6 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold tracking-[-0.01em]">{draft.company}</h2>
          <p className="truncate text-2xs text-fg-3">{[SEGMENT_LABELS[draft.segment], draft.name && `${draft.name}${draft.role ? `, ${draft.role}` : ''}`, draft.value ? `${money(draft.value)} estimated` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        <SaveState state={state} />
        <FitBadge fit={fit} />
        <Select label="Status" className="w-40" value={draft.status} onChange={(status) => change({ status })} options={PROSPECT_STATUSES.map((s) => ({ value: s, label: PROSPECT_LABELS[s] }))} />
        <IconButton label="Delete prospect" icon={Trash2} onClick={remove} />
      </header>
      <div className="grid xl:grid-cols-2">
        <div className="xl:border-r xl:border-line">
          <Section title="Qualify">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Type"><Select label="Type" value={draft.segment} onChange={(segment) => change({ segment })} options={SEGMENTS.map((s) => ({ value: s, label: SEGMENT_LABELS[s] }))} /></Field>
              <Field label="Team"><Select label="Team size" value={draft.size} onChange={(size) => change({ size })} options={SIZES.map((s) => ({ value: s, label: SIZE_LABELS[s] }))} /></Field>
              <Field label="Relationship" hint={WARMTH_HINTS[draft.warmth]}><Select label="Relationship" value={draft.warmth} onChange={(warmth) => change({ warmth })} options={WARMTH.map((s) => ({ value: s, label: WARMTH_LABELS[s] }))} /></Field>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Buying signals">
              {SIGNALS.map((s) => <Chip key={s} on={draft.signals.includes(s)} onClick={() => toggle(s)}>{SIGNAL_LABELS[s]}</Chip>)}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Red flags">
              {RED_FLAGS.map((s) => <Chip key={s} danger on={draft.signals.includes(s)} onClick={() => toggle(s)}>{SIGNAL_LABELS[s]}</Chip>)}
            </div>
            <div className="mt-4 flex items-start gap-4" data-testid="fit">
              <div className="w-24 shrink-0">
                <p className="tnum text-2xl leading-none font-semibold tracking-[-0.02em]">{fit.score}</p>
                <p className="mt-1 text-2xs text-fg-3">{fit.label}</p>
              </div>
              <ul className="min-w-0 flex-1 space-y-0.5 text-2xs">
                {fit.reasons.slice(0, 6).map((r) => (
                  <li key={r.text} className="flex gap-2"><span className={cx('tnum w-7 shrink-0 text-right', r.points < 0 ? 'text-bad' : 'text-fg-3')}>{r.points > 0 ? `+${r.points}` : r.points}</span><span className="text-fg-2">{r.text}</span></li>
                ))}
              </ul>
            </div>
          </Section>
          <Section title="Facts to mention">
            <Textarea aria-label="Facts to mention" rows={4} value={draft.notes} placeholder="Concrete things you noticed: a launch, an ad that is running, a video that underperforms, a post they wrote" onChange={(e) => change({ notes: e.target.value })} />
          </Section>
          <Section title="Contact">
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Company" {...bind('company')} />
              <TextField label="Website" {...bind('website')} />
              <TextField label="Contact name" {...bind('name')} />
              <TextField label="Role" {...bind('role')} />
              <TextField label="Email" type="email" {...bind('email')} />
              <TextField label="Other channel" placeholder="LinkedIn, X or Instagram" {...bind('channel')} />
              <TextField label="Lead source" {...bind('source')} />
              <NumberField label="Estimated value (£)" value={draft.value} onChange={(v) => change({ value: v ?? 0 })} />
            </div>
          </Section>
          <Section title="Research" action={<div className="flex items-center gap-2">
            <Tip label="Lets the editor search the web and read their site"><span><Switch checked={web} onChange={setWeb} label="Use the web" /></span></Tip>
            <ActionEditor choice={researcher} />
            <Button size="sm" icon={web ? Globe : Wand} busy={busy === 'research'} disabled={!researcher.ready} onClick={() => void ask('research')}>{draft.research ? 'Research again' : 'Research'}</Button>
          </div>}>
            <Textarea aria-label="Research summary" rows={8} value={draft.research} placeholder="What they do, their video today, and two or three hooks for a first message." onChange={(e) => change({ research: e.target.value })} />
          </Section>
        </div>
        <div>
          <Section title="Play" action={draft.play !== suggested ? <Button size="sm" variant="ghost" onClick={() => change({ play: suggested })}>Use {PLAY_INFO[suggested].label.toLowerCase()}</Button> : <span className="text-2xs text-fg-4">Suggested for this lead</span>}>
            <Select label="Play" value={draft.play} onChange={(play) => change({ play })} options={PLAYS.map((x) => ({ value: x, label: PLAY_INFO[x].label }))} />
            <p className="mt-2 text-xs text-fg-2">{PLAY_INFO[draft.play].summary}</p>
            <ol className="mt-2 list-decimal space-y-0.5 pl-4 text-2xs text-fg-3">{PLAY_INFO[draft.play].steps.map((s) => <li key={s}>{s}</li>)}</ol>
          </Section>
          <Section title={c.stage === 'closed' ? 'Message' : c.label} action={c.stage !== 'closed' && c.stage !== 'done' ? <div className="flex min-w-0 items-center gap-1.5">
            {c.stage !== 'reply' && <Tip label="A plain message from the facts and play, no editor needed"><Button size="sm" variant="ghost" icon={FileText} onClick={useTemplate}>Template</Button></Tip>}
            <ActionEditor choice={writer} />
            <Button size="sm" icon={Wand} busy={busy === 'draft'} disabled={!writer.ready} onClick={() => void ask('draft')}>{draft.draft ? 'Redraft' : 'Draft'}</Button>
          </div> : null}>
            {c.note && <p className="mb-2 text-2xs text-fg-3" data-testid="cadence-note">{c.note}</p>}
            <Textarea aria-label="Draft message" rows={9} value={draft.draft} onChange={(e) => change({ draft: e.target.value })} />
            <MessageCheck notes={c.stage === 'closed' ? [] : checkMessage(draft.draft, c.stage)} />
            <div className="mt-2 flex flex-wrap gap-2">
              <Button icon={Copy} disabled={!draft.draft.trim()} onClick={() => void copy(draft.draft.trim(), 'Message copied')}>Copy</Button>
              <Tip label="Logs it and schedules the next follow-up"><Button icon={Send} disabled={!draft.draft.trim()} onClick={sent}>I sent it</Button></Tip>
              {c.sent > 0 && reply === null && <Button icon={MessageSquareReply} onClick={() => setReply('')}>They replied</Button>}
            </div>
            {reply !== null && (
              <div className="mt-3 flex flex-col gap-2">
                <Textarea autoFocus aria-label="Their reply" rows={3} value={reply} placeholder="Paste or summarise their reply" onChange={(e) => setReply(e.target.value)} />
                <div className="flex gap-2"><Button variant="primary" disabled={!reply.trim()} onClick={replied}>Log reply</Button><Button variant="ghost" onClick={() => setReply(null)}>Cancel</Button></div>
              </div>
            )}
            <p className="mt-3 text-2xs text-fg-4">You send it yourself. Made Studio never sends messages.</p>
          </Section>
          <Section title="Next step">
            <div className="flex flex-wrap items-end gap-2">
              <TextField label="Follow up on" type="date" {...bind('followUp')} />
              {proposal
                ? <Button variant={c.stage === 'reply' && proposal.status === 'draft' ? 'primary' : 'secondary'} icon={FileText} onClick={() => onProposal(proposal.id)}>Open proposal</Button>
                : draft.status !== 'won' && <Tip label="Three priced options from your rate card, with their goal"><Button variant={c.stage === 'reply' ? 'primary' : 'secondary'} icon={FileText} busy={busy === 'proposal'} onClick={() => void propose()}>Write proposal</Button></Tip>}
              {draft.status !== 'won' && <Button variant="secondary" icon={Trophy} busy={busy === 'won'} onClick={() => void win()}>Won: make a client</Button>}
              {draft.status === 'won' && draft.clientId && <>
                <Button icon={Clapperboard} onClick={() => useApp.setState({ clientChoice: draft.clientId, newProject: true })}>Start a video</Button>
                <Button variant="ghost" icon={ArrowRight} onClick={() => { useApp.setState({ focus: draft.clientId }); useApp.getState().go('clients') }}>Open client</Button>
              </>}
            </div>
          </Section>
          <Section title="History"><History history={draft.history} onChange={(history) => change({ history })} /></Section>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- today

function TodayRow({ p, action, onOpen }: { p: Prospect; action: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} data-testid="today-row"
      className="flex w-full items-center gap-4 border-b border-line px-6 py-2.5 text-left transition-colors duration-100 last:border-0 hover:bg-hover/60">
      <span className="w-10 shrink-0"><FitBadge fit={fitScore(p)} compact /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{p.company}</span>
        <span className="block truncate text-2xs text-fg-3">{action}</span>
      </span>
      <span className="shrink-0 text-2xs text-fg-3">{PLAY_INFO[p.play].label}</span>
      <ArrowRight size={14} className="shrink-0 text-fg-4" />
    </button>
  )
}

function Today({ items, open, onFind, onPlaybook, onProposal, onGoal }: { items: Prospect[]; open: (id: string) => void; onFind: () => void; onPlaybook: () => void; onProposal: (id: string) => void; onGoal: () => void }) {
  const settings = useApp((s) => s.settings)
  const profile = settings?.outreach ?? DEFAULT_PROFILE
  const proposals = useRecords('proposals').items ?? []
  const { put, save } = useRecords('prospects')
  const writer = useActionEditor('outreach')
  const [drafting, setDrafting] = useState<{ done: number; total: number } | null>(null)
  const q = todayQueue(items, today(), Math.max(3, Math.ceil(profile.weeklyTarget / 5)))
  const chase = proposalsToChase(proposals, today())
  const groups: { title: string; list: Prospect[]; action: (p: Prospect) => string }[] = [
    { title: 'Replies to answer', list: q.replies, action: (p) => `${PROSPECT_LABELS[p.status]} · answer today and move to a call or a small paid project` },
    { title: 'Follow-ups due', list: q.due, action: (p) => `${cadence(p).label} · ${p.followUp < today() ? `due ${shortDate(p.followUp)}` : 'due today'}${p.draft.trim() ? ' · drafted' : ''}` },
    { title: 'Contact next', list: q.ready, action: (p) => `First message · ${p.draft.trim() ? 'drafted, check and send' : PLAY_INFO[p.play].summary}` },
    { title: 'Research next', list: q.research, action: (p) => p.notes.trim() ? `Find a hook · ${p.notes.split('\n')[0].slice(0, 80)}` : 'Find two concrete facts to mention' }
  ]
  const toDraft = [...q.due, ...q.ready].filter((p) => !p.draft.trim())
  /** Drafts every due follow-up and first message in turn, with the editor chosen, or from the template when there is none. Stops at the first that fails: the next would too. */
  const draftAll = async () => {
    const editorId = writer.ready ? await writer.start() : null
    if (writer.ready && !editorId) return
    setDrafting({ done: 0, total: toDraft.length })
    let made = 0
    for (const [i, p] of toDraft.entries()) {
      if (editorId) {
        const result = await attempt(() => api('ai.outreach', { id: p.id, editorId }), `The draft for ${p.company} did not finish`)
        if (!result) break
        put(result.record)
      } else {
        await save(p.id, { ...p, draft: templateMessage(p, profile, settings?.businessName ?? '') })
      }
      made++
      setDrafting({ done: i + 1, total: toDraft.length })
    }
    setDrafting(null)
    if (made) toast.success(`Drafted ${made} ${made === 1 ? 'message' : 'messages'}`, { description: 'Open each one, check it against the notes under the message, and send it yourself.' })
  }
  const empty = groups.every((g) => !g.list.length) && !chase.length
  return (
    <div className="mx-auto max-w-[880px] py-2">
      <GoalStrip prospects={items} proposals={proposals} onSetGoal={onGoal} />
      {!profile.offer.trim() && (
        <div className="flex items-center gap-3 border-b border-line px-6 py-3 text-xs">
          <span className="flex-1 text-fg-2">Write down who you help and your small first offer. Every draft uses it.</span>
          <Button size="sm" onClick={onPlaybook}>Set up your offer</Button>
        </div>
      )}
      {toDraft.length > 1 && (
        <div className="flex items-center gap-3 border-b border-line px-6 py-3 text-xs" data-testid="draft-all">
          <span className="tnum flex-1 text-fg-2">{drafting ? `Drafting ${Math.min(drafting.done + 1, drafting.total)} of ${drafting.total}…` : `${toDraft.length} messages to write today.`}</span>
          <ActionEditor choice={writer} disabled={!!drafting} />
          <Tip label={writer.ready ? 'Each one is drafted from its facts and play. Nothing is sent.' : 'Fills each from the template. Choose a signed-in editor for tailored drafts.'}>
            <span><Button size="sm" icon={writer.ready ? Wand : FileText} busy={!!drafting} onClick={() => void draftAll()}>Draft all</Button></span>
          </Tip>
        </div>
      )}
      {chase.length > 0 && (
        <section className="border-b border-line" data-testid="today-proposals">
          <h3 className="flex items-baseline gap-2 px-6 pt-5 pb-2 text-sm font-semibold">Proposals to chase<span className="tnum text-2xs font-normal text-fg-4">{chase.length}</span></h3>
          {chase.map((p) => (
            <button key={p.id} type="button" onClick={() => onProposal(p.id)} className="flex w-full items-center gap-4 border-b border-line px-6 py-2.5 text-left transition-colors duration-100 last:border-0 hover:bg-hover/60">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.recipient || p.title}</span>
                <span className="block truncate text-2xs text-fg-3">Sent {shortDate(p.sentAt)} · {p.validUntil && p.validUntil < today() ? 'expired: one last nudge, then close it' : 'ask which option suits, or what is holding them back'}</span>
              </span>
              <ArrowRight size={14} className="shrink-0 text-fg-4" />
            </button>
          ))}
        </section>
      )}
      {groups.filter((g) => g.list.length).map((g) => (
        <section key={g.title} className="border-b border-line" data-testid={`today-${g.title}`}>
          <h3 className="flex items-baseline gap-2 px-6 pt-5 pb-2 text-sm font-semibold">{g.title}<span className="tnum text-2xs font-normal text-fg-4">{g.list.length}</span></h3>
          {g.list.map((p) => <TodayRow key={p.id} p={p} action={g.action(p)} onOpen={() => open(p.id)} />)}
        </section>
      ))}
      <CheckIns prospects={items} />
      {empty && <Empty icon={Check} title="Nothing due today" action={<Button icon={Radar} onClick={onFind}>Find leads</Button>}>Every reply is answered and every follow-up is sent.</Empty>}
    </div>
  )
}

// ---------------------------------------------------------------- playbook

function Playbook({ prospects }: { prospects: Prospect[] }) {
  const saved = useApp((s) => s.settings?.outreach) ?? DEFAULT_PROFILE
  const [f, setF] = useState<OutreachProfile>(saved)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const set = (patch: Partial<OutreachProfile>) => {
    const next = { ...f, ...patch }
    setF(next)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void useApp.getState().saveSettings({ outreach: next }), 500)
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const days = CADENCE.reduce<number[]>((acc, d) => [...acc, (acc.at(-1) ?? 0) + d], [0])
  return (
    <div className="grid xl:grid-cols-2" data-testid="playbook">
      <div className="xl:border-r xl:border-line">
        <Section title="Who you help">
          <div className="flex flex-col gap-3">
            <TextField label="Ideal client" placeholder="SaaS and app founders with 3–50 people who launch often" value={f.idealClient} onChange={(idealClient) => set({ idealClient })} />
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Types you target">
              {SEGMENTS.filter((s) => s !== 'other').map((s) => <Chip key={s} on={f.segments.includes(s)} onClick={() => set({ segments: f.segments.includes(s) ? f.segments.filter((x) => x !== s) : [...f.segments, s] })}>{SEGMENT_LABELS[s]}</Chip>)}
            </div>
          </div>
        </Section>
        <Section title="Your offer">
          <div className="grid grid-cols-2 gap-3">
            <TextField className="col-span-2" label="What you make" placeholder="15–30s kinetic product ads for launches and paid social" value={f.offer} onChange={(offer) => set({ offer })} />
            <TextField label="Small paid first project" placeholder="One 15s launch ad, 3-day turnaround" value={f.firstProject} onChange={(firstProject) => set({ firstProject })} />
            <NumberField label="Its price (£)" value={f.price} onChange={(v) => set({ price: v ?? 0 })} />
            <TextField className="col-span-2" label="Proof" multiline rows={3} placeholder="A result, a testimonial or your best link" value={f.proof} onChange={(proof) => set({ proof })} />
            <NumberField label="New conversations a week" step="1" value={f.weeklyTarget} onChange={(v) => set({ weeklyTarget: Math.round(v ?? 0) })} />
          </div>
        </Section>
        <Section title="Where to find them">
          <div className="flex flex-col">
            {leadSources(f.segments).map((s) => (
              <div key={s.title} className="flex items-start gap-3 border-b border-line py-2 last:border-0">
                <div className="min-w-0 flex-1"><p className="text-xs font-medium">{s.title}</p><p className="text-2xs text-fg-3">{s.how}</p></div>
                <Tip label={`Copy “${s.search}”`}><IconButton label={`Copy search for ${s.title}`} icon={Copy} onClick={() => void copy(s.search, 'Search copied')} /></Tip>
              </div>
            ))}
          </div>
        </Section>
      </div>
      <div>
        <Section title="Plays">
          <div className="flex flex-col">
            {PLAYS.map((x) => (
              <div key={x} className="border-b border-line py-2 last:border-0">
                <p className="text-xs font-medium">{PLAY_INFO[x].label}</p>
                <p className="text-2xs text-fg-3">{PLAY_INFO[x].summary}</p>
              </div>
            ))}
          </div>
        </Section>
        <RateCardSection />
        <Section title="Follow-up cadence">
          <ol className="flex flex-col">
            {days.map((d, i) => (
              <li key={d} className="flex gap-3 border-b border-line py-2 text-xs last:border-0">
                <span className="tnum w-14 shrink-0 text-fg-3">Day {d}</span>
                <span className="text-fg-2">{i === 0 ? 'First message, built on one concrete fact.' : FOLLOW_UP_NOTES[i - 1]}</span>
              </li>
            ))}
          </ol>
        </Section>
        <Working prospects={prospects} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- page

export function Outreach() {
  const { items, save, remove, reload } = useRecords('prospects')
  const focus = useApp((s) => s.focus)
  const profile = useApp((s) => s.settings?.outreach) ?? DEFAULT_PROFILE
  const [view, setView] = useState<View>(() => (localStorage.getItem('outreach-view') as View | null) ?? 'today')
  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState<'open' | 'all' | 'due' | ProspectStatus>('open')
  const [sort, setSort] = useState<'next' | 'fit'>('next')
  const [query, setQuery] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [proposalFocus, setProposalFocus] = useState<string | null>(null)
  const showProposal = (pid: string) => { setProposalFocus(pid); show('proposals') }
  const show = (v: View) => { setView(v); localStorage.setItem('outreach-view', v) }
  const open = (id: string) => { setSelected(id); setFilter('all'); show('pipeline') }
  useEffect(() => { if (focus) { open(focus); useApp.setState({ focus: null }) } }, [focus])
  const shown = useMemo(() => (items ?? [])
    .filter((p) => filter === 'all' ? true : filter === 'open' ? OPEN.includes(p.status) : filter === 'due' ? !!p.followUp && p.followUp <= today() && OPEN.includes(p.status) : p.status === filter)
    .filter((p) => `${p.company} ${p.name} ${p.industry} ${p.email} ${p.notes}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => sort === 'fit'
      ? fitScore(b).score - fitScore(a).score || a.company.localeCompare(b.company)
      : (a.followUp || '9').localeCompare(b.followUp || '9') || fitScore(b).score - fitScore(a).score), [items, filter, query, sort])
  useEffect(() => { if (shown.length && !items?.some((p) => p.id === selected)) setSelected(shown[0].id) }, [shown])
  const current = items?.find((p) => p.id === selected) ?? null
  const stats = outreachStats(items ?? [], today(), profile.weeklyTarget)

  const importCsv = async () => {
    const result = await attempt(() => api('outreach.import'), 'Import failed')
    if (!result) return
    await reload()
    toast.success(`Imported ${result.added} prospects`, {
      description: [result.duplicates && `${result.duplicates} already here were left unchanged`, result.skipped && `${result.skipped} rows had no company`, result.unmapped.length && `Ignored columns: ${result.unmapped.slice(0, 5).join(', ')}`].filter(Boolean).join('. ') || undefined
    })
  }
  const exportCsv = async () => {
    const path = await attempt(() => api('outreach.export'), 'Export failed')
    if (path) toast.success('Prospects exported', { description: path })
  }

  return (
    <Page title="Outreach" actions={<>
      <Menu trigger={<Button icon={Upload} aria-label="Import and export">Import</Button>} items={[
        { label: 'Import CSV', icon: Upload, onSelect: () => void importCsv() },
        { label: 'Read Google Sheets', icon: Sheet, onSelect: () => setSheetOpen(true) },
        'separator',
        { label: 'Export CSV', icon: Download, onSelect: () => void exportCsv(), disabled: !items?.length }
      ]} />
      <Button icon={Radar} onClick={() => setFindOpen(true)}>Find leads</Button>
      <Button variant="primary" icon={Plus} onClick={() => openDialog('prospect')}>New prospect</Button>
    </>}>
      {!items ? <Spinner label="Loading prospects" /> : (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-11 shrink-0 items-center gap-4 border-b border-line px-4">
            <Segmented label="View" value={view} onChange={show} options={[{ value: 'today', label: 'Today' }, { value: 'pipeline', label: 'Pipeline' }, { value: 'proposals', label: 'Proposals' }, { value: 'playbook', label: 'Playbook' }]} />
            <span className="flex-1" />
            <span className="tnum text-2xs text-fg-3" data-testid="outreach-stats">
              <span className={stats.target && stats.sentWeek >= stats.target ? 'text-ok' : 'text-fg-2'}>{stats.sentWeek}{stats.target ? ` of ${stats.target}` : ''}</span> sent this week
              {stats.replyRate !== null && <> · {stats.replyRate}% replied</>}
              {stats.won > 0 && <> · {stats.won} won</>}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {view === 'playbook' ? <Playbook prospects={items} /> : view === 'proposals' ? <Proposals focus={proposalFocus} onFocused={() => setProposalFocus(null)} /> : !items.length ? (
              <Empty big icon={Send} title="No leads yet" action={<>
                <Button variant="primary" icon={Plus} onClick={() => openDialog('prospect')}>New prospect</Button>
                <Button icon={Radar} onClick={() => setFindOpen(true)}>Find leads</Button>
                <Button icon={Upload} onClick={() => void importCsv()}>Import CSV</Button>
              </>}>
                Small teams that already market themselves and need video now. Start with your playbook, then add ten.
              </Empty>
            ) : view === 'today' ? <Today items={items} open={open} onFind={() => setFindOpen(true)} onPlaybook={() => show('playbook')} onProposal={showProposal} onGoal={() => useApp.getState().go('settings')} /> : (
              <MasterDetail
                list={<>
                  <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
                    <Search size={14} className="text-fg-4" />
                    <input aria-label="Search prospects" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-3" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
                    <Select label="Sort" className="!h-6 w-28 text-xs" value={sort} onChange={setSort} options={[{ value: 'next', label: 'Next step' }, { value: 'fit', label: 'Best fit' }]} />
                    <Select label="Show" className="!h-6 w-32 text-xs" value={filter} onChange={setFilter}
                      options={[{ value: 'open', label: 'Open' }, { value: 'due', label: 'Follow-up due' }, { value: 'all', label: 'All' }, ...PROSPECT_STATUSES.map((s) => ({ value: s, label: PROSPECT_LABELS[s] }))]} />
                  </div>
                  <div className="tnum shrink-0 border-b border-line px-4 py-1.5 text-2xs text-fg-3">{shown.length} shown · {money(items.filter((p) => OPEN.includes(p.status)).reduce((n, p) => n + p.value, 0))} open pipeline</div>
                  <div className="min-h-0 flex-1 overflow-auto">
                    {shown.map((p) => (
                      <ListRow key={p.id} testId="prospect-row" selected={p.id === selected} onClick={() => setSelected(p.id)}
                        title={<span className="flex items-center gap-2"><FitBadge fit={fitScore(p)} compact /><span className="truncate">{p.company}</span></span>}
                        meta={[PROSPECT_LABELS[p.status], SEGMENT_LABELS[p.segment], p.name].filter(Boolean).join(' · ')}
                        aside={p.followUp ? <span className={p.followUp <= today() && OPEN.includes(p.status) ? 'text-warn' : ''}>{shortDate(p.followUp)}</span> : null} />
                    ))}
                    {!shown.length && <p className="p-4 text-xs text-fg-3">No prospects match.</p>}
                  </div>
                </>}
                detail={current && <Detail key={current.id} p={current} onProposal={showProposal} save={(id, data) => save(id, data)}
                  remove={() => void remove(current.id)} />} />
            )}
          </div>
        </div>
      )}
      <SheetImport open={sheetOpen} onClose={() => setSheetOpen(false)} onDone={reload} />
      <FindLeads open={findOpen} onClose={() => setFindOpen(false)} onDone={async () => { await reload(); show('pipeline'); setFilter('research') }} />
    </Page>
  )
}

// ---------------------------------------------------------------- finding leads

/** An editor suggests leads that fit the playbook. The user reviews each one; only chosen leads are added. */
function FindLeads({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => Promise<void> | void }) {
  const choice = useActionEditor('leads')
  const [focus, setFocus] = useState('')
  const [busy, setBusy] = useState(false)
  const [leads, setLeads] = useState<LeadSuggestion[] | null>(null)
  const [chosen, setChosen] = useState<Set<number>>(new Set())
  useEffect(() => { if (open) { setLeads(null); setChosen(new Set()) } }, [open])
  const find = async () => {
    const editorId = choice.ready ? await choice.start() : null
    if (!editorId) return
    setBusy(true)
    const result = await attempt(() => api('ai.leads', { web: true, focus, editorId }), 'No leads came back')
    setBusy(false)
    if (!result) return
    setLeads(result.leads)
    setChosen(new Set(result.leads.map((_, i) => i)))
    if (!result.leads.length) toast.message('No leads that fit came back. Try a narrower focus.')
  }
  const add = async () => {
    const picked = (leads ?? []).filter((_, i) => chosen.has(i))
    setBusy(true)
    const result = await attempt(() => api('outreach.addLeads', { leads: picked }), 'Could not add them')
    setBusy(false)
    if (!result) return
    await onDone()
    onClose()
    toast.success(`Added ${result.added} leads to research`, { description: result.duplicates ? `${result.duplicates} were already here.` : undefined })
  }
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} width={640} title="Find leads"
      description="The editor you choose searches public pages for small businesses that fit your playbook. Nobody is contacted. Check each fact before you use it."
      footer={<>{!leads?.length && <><ActionEditor choice={choice} label="Search with" disabled={busy} /><span className="flex-1" /></>}<Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>{leads?.length
        ? <Button variant="primary" busy={busy} disabled={!chosen.size} onClick={() => void add()}>Add {chosen.size} to research</Button>
        : <Button variant="primary" icon={Radar} busy={busy} disabled={!choice.ready} onClick={() => void find()}>Find leads</Button>}</>}>
      {!leads ? (
        <Field label="Focus" hint="Optional. Your playbook’s ideal client and types are always used.">
          <Input autoFocus value={focus} placeholder="Fitness apps that launched this month" onChange={(e) => setFocus(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void find() }} />
        </Field>
      ) : (
        <div className="-mx-1 flex max-h-[420px] flex-col overflow-auto" data-testid="lead-suggestions">
          {leads.map((l, i) => {
            const fit = fitScore({ segment: l.segment, size: l.size, warmth: 'cold', signals: l.signals, email: '', phone: '', website: l.website, channel: l.website ? 'site' : '', clientId: '' })
            return (
              <label key={`${l.company}-${i}`} className="flex cursor-default items-start gap-3 rounded-md px-1 py-2 hover:bg-hover/60">
                <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={chosen.has(i)} onChange={() => setChosen((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><span className="font-medium">{l.company}</span><FitBadge fit={fit} compact /><span className="text-2xs text-fg-3">{SEGMENT_LABELS[l.segment]} · {SIZE_LABELS[l.size]}</span></span>
                  {l.facts && <span className="mt-0.5 block text-2xs text-fg-2">{l.facts}</span>}
                  {(l.website || l.source) && <span className="mt-0.5 block truncate text-2xs text-fg-4">{[l.website, l.source].filter(Boolean).join(' · ')}</span>}
                </span>
              </label>
            )
          })}
        </div>
      )}
    </Dialog>
  )
}

/** Read-only import from a Google Sheets link: new rows become prospects, existing prospects are left alone. */
function SheetImport({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => Promise<void> | void }) {
  const saved = useApp((s) => s.settings?.sheetsUrl ?? '')
  const [url, setUrl] = useState(saved)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) setUrl(saved) }, [open])
  const valid = sheetCsvUrl(url) !== null
  const run = async () => {
    setBusy(true)
    const result = await attempt(() => api('outreach.importSheet', { url }), 'Could not read the sheet')
    setBusy(false)
    if (!result) return
    await onDone()
    void useApp.getState().saveSettings({ sheetsUrl: url.trim() })
    onClose()
    toast.success(result.added ? `Added ${result.added} new prospects` : 'No new prospects', {
      description: [result.duplicates && `${result.duplicates} already here were left unchanged`, result.skipped && `${result.skipped} rows had no company`, result.unmapped.length && `Ignored columns: ${result.unmapped.slice(0, 5).join(', ')}`].filter(Boolean).join('. ') || undefined
    })
  }
  return (
    <Dialog open={open} onClose={onClose} width={560} title="Read from Google Sheets"
      description="Adds rows that are not already here. Nothing in Made Studio is overwritten and the sheet is never changed."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!valid} onClick={() => void run()}>{saved && saved === url ? 'Read again' : 'Read sheet'}</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="Sheet link" hint={url && !valid ? 'Paste a docs.google.com/spreadsheets link.' : 'The link is remembered so you can read the sheet again later.'}>
          <Input autoFocus value={url} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <ol className="list-decimal space-y-1 pl-4 text-xs text-fg-2">
          <li>In Google Sheets, choose <span className="text-fg">File › Share › Publish to web</span>.</li>
          <li>Pick the outreach tab and <span className="text-fg">Comma-separated values (.csv)</span>, then Publish.</li>
          <li>Paste that link here. A sheet shared as “Anyone with the link can view” also works.</li>
        </ol>
        <p className="text-2xs text-fg-3">Columns are matched by name, the same way as CSV import. Made Studio does not sign in to Google.</p>
      </div>
    </Dialog>
  )
}
