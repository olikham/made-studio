import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  ArrowUp, Bookmark, Brain, Check, ChevronRight, CircleAlert, CircleX, Clock, Copy, FileDiff, FileText, Folder, FolderPlus, LoaderCircle,
  Paperclip, Pencil, Eye, RotateCcw, Search, ShieldAlert, Square, Terminal, Undo2, Wrench, X, FastForward, BookOpen, ChevronDown
} from 'lucide-react'
import { EDIT_ROLES, ROLES, type AgentEvent, type AgentId, type AgentRequest, type AgentSession, type Editor, type Project, type PromptPreset, type RoleId, type StudioProgress } from '@shared/types'
import { issueText, plainPrompt } from '@shared/mode'
import { pathSteps, quickEdits, type PathStep } from '@shared/quick-edits'
import { ago, api, attempt, cx, duration, roughAssembly, timecode, useApp, useBusiness } from '../lib'
import { NEAR_LIMIT, peakUse, roomiestEditor, usageSummary } from '@shared/limits'
import { Button, Dialog, IconButton, Menu, Select, Textarea, Tip } from '../ui'
import { EditorPicker, MANUAL, preferredEditor, SignInDialog } from '../editors'
import { VERSION_BRIEF, compose, seek, useWork } from './store'
import { ReferenceBoard, ReferenceStrip, useReferences } from './references'
import { isCompositionEdit, projectFileUrl, reviewLabel, reviewPrompt } from '@shared/review'
import { folderLabel } from '@shared/attachments'
import { droppedPaths, importAndAttach } from '../pages/actions'

type Starter = { label: string; short: string; note: string; role: RoleId; text: string }

/** The path to a strong video, in order. Each step builds on the files the one before it wrote. */
const STARTERS: Starter[] = [
  { label: 'Analyse the brief and footage', short: 'Analyse', note: 'Finds the hook, the message and anything missing.', role: 'director',
    text: 'Analyse this video before anything is made. Read the brief and PROJECT_CONTEXT.md, read the house style skill if one fits, and look at every imported asset: read studio/FOOTAGE.md (transcripts, cuttable pauses, filler words, likely retakes and shots, logged on this machine) and open its overview sheets for each clip; open the images. Write studio/ANALYSIS.md with: the one message the viewer must leave with, the audience and platform, three hook ideas for the first second, the story in five beats or fewer, which assets to use where, what is missing or weak, and the production risks. Be specific and opinionated. Do not edit the composition.' },
  { label: 'Write the creative direction', short: 'Direction', note: 'Sets the look: type, colour, motion and pacing.', role: 'director',
    text: 'Write studio/DIRECTION.md from studio/ANALYSIS.md (if present), the brief, the brand guidelines and the house style skill if one fits. Give concrete values, not adjectives: fonts with weights and sizes, colours as hex, the background, easing curves with durations, the stagger, the cut rhythm in seconds, the transition language, the sound approach, and three things this video must never do. Do not edit the composition.' },
  { label: 'Draft a storyboard', short: 'Storyboard', note: 'Plans every scene to fill the length.', role: 'storyboard',
    text: 'Write studio/STORYBOARD.md from studio/DIRECTION.md and studio/ANALYSIS.md (if present), filling the target length exactly. The first scene must hook within one second. For every scene give the time range, the exact on-screen words, what is visible, how it moves, the sound, and how it becomes the next scene. Use several distinct visual ideas, not a run of text cards. Do not edit the composition.' },
  { label: 'Build the first cut', short: 'First cut', note: 'Builds it, then checks every frame by eye.', role: 'motion',
    text: 'Build the video to studio/STORYBOARD.md and studio/DIRECTION.md (if present), or from the brief if they are not, using the imported assets where they fit. If studio/ASSEMBLY.md exists, the talking footage is already cut to its words on the timeline (ids assembly-1 onwards): keep those cuts and build on them. Otherwise read studio/FOOTAGE.md first: cut every pause, filler word and weaker retake it lists from talking footage (on silent frames, with 10ms audio fades), and use its overview sheets to choose shots. Fill the target length. Put each scene\'s beat times together at the top of its code so retiming is easy. Then follow "After you edit" in full and fix everything the snapshots show.' },
  { label: 'Quality review', short: 'Review', note: 'Watches it back and lists anything to fix.', role: 'qa',
    text: 'Review the current video as a demanding client and a senior motion designer would. Run hyperframes check and hyperframes snapshot --review, then study every review image against the quality bar in CLAUDE.md, the brief, studio/DIRECTION.md and the house style if one fits. Record each problem in studio/QA.md with its timestamp, worst first, including weak moments that are not strictly errors. Do not edit composition files.' }
]

/** Everything above in one run, for when speed matters more than approving each step. */
const WHOLE: Starter = {
  label: 'Make the whole video', short: 'Whole video', note: 'Analysis, direction, storyboard, build and review in one run.', role: 'motion',
  text: 'Make this video from start to finish in one run, as a senior motion designer would.\n1. Read the brief, PROJECT_CONTEXT.md and the house style skill if one fits, and look at every imported asset. Write studio/ANALYSIS.md: the one message, the audience, the hook, the story in five beats or fewer, and what is missing.\n2. Write studio/DIRECTION.md with concrete values: fonts and sizes, hex colours, eases and durations, cut rhythm, transitions and sound.\n3. Write the storyboard to studio/STORYBOARD.md, filling the target length, with a hook in the first second.\n4. Build the composition to that storyboard, using the imported assets where they fit.\n5. Follow "After you edit" in full, with at least two rounds of snapshot review, fixing everything below the quality bar.\nReport what you made and what you would improve with more time.'
}

const TOOL_ICON: Record<string, typeof Wrench> = { Bash: Terminal, PowerShell: Terminal, Command: Terminal, Read: FileText, Write: Pencil, Edit: Pencil, Glob: Search, Grep: Search, Skill: BookOpen }

/** Minimal safe formatting: bold and inline code. Text is never interpreted as HTML. */
const rich = (text: string) => text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, i) =>
  part.startsWith('**') && part.endsWith('**') ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>
    : part.startsWith('`') && part.endsWith('`') && part.length > 1 ? <code key={i} className="rounded-[3px] bg-raised px-1 font-mono text-[11.5px]">{part.slice(1, -1)}</code> : part)

function Tool({ e }: { e: Extract<AgentEvent, { t: 'tool' }> }) {
  const Icon = TOOL_ICON[e.name] ?? Wrench
  const State = e.status === 'running' ? LoaderCircle : e.status === 'ok' ? Check : e.status === 'denied' ? ShieldAlert : CircleX
  const tone = e.status === 'ok' ? 'text-ok' : e.status === 'running' ? 'text-fg-3 spin' : e.status === 'denied' ? 'text-warn' : 'text-bad'
  return (
    <details className="group rounded-sm border border-line" data-tool={e.name} data-state={e.status}>
      <summary className="flex h-7 cursor-default list-none items-center gap-2 px-2 hover:bg-hover">
        <Icon size={13} className="shrink-0 text-fg-3" />
        <span className="shrink-0 text-xs text-fg-2">{e.name}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg-3">{e.summary.replace(/^.*[\\/](?=[^\\/]+$)/, (m) => (e.name === 'Bash' || e.name === 'Command' ? m : '…/'))}</span>
        <State size={13} aria-label={e.status} className={cx('shrink-0', tone)} />
        <ChevronRight size={12} className="shrink-0 text-fg-4 transition-transform duration-100 group-open:rotate-90" />
      </summary>
      <pre className="selectable max-h-52 overflow-auto border-t border-line bg-chrome p-2 font-mono text-[11px] leading-4 whitespace-pre-wrap text-fg-2">{e.summary}{e.output ? `\n\n${e.output}` : ''}</pre>
    </details>
  )
}

function Review({ e, dir, canFix, onFix }: { e: Extract<AgentEvent, { t: 'review' }>; dir: string; canFix: boolean; onFix: () => void }) {
  const busy = useWork((w) => w.busy)
  const [open, setOpen] = useState<string | null>(null)
  // Frames of older runs are cleared to save space; the conversation says so instead of showing broken images.
  const [cleared, setCleared] = useState(false)
  return (
    <div className="flex flex-col gap-1.5 rounded-sm border border-line p-2" data-testid="review-sheets">
      <div className="flex min-h-6 items-center gap-2 text-xs">
        {e.error ? <CircleAlert size={13} className="shrink-0 text-warn" /> : <Eye size={13} className="shrink-0 text-fg-3" />}
        <span className="min-w-0 flex-1 text-fg-2">{reviewLabel(e)}{cleared && <span className="text-fg-3"> · frames cleared to save space</span>}</span>
        {canFix && !cleared && <Button size="sm" icon={Wrench} disabled={!!busy} onClick={onFix} data-testid="review-fix">Send back to fix</Button>}
      </div>
      {e.images.length > 0 && !cleared && (
        <div className="flex gap-1.5 overflow-x-auto">
          {e.images.map((rel) => (
            <button key={rel} type="button" data-testid="review-sheet" title={rel.split('/').pop()} onClick={() => setOpen(rel)}
              className="shrink-0 overflow-hidden rounded-[4px] border border-line outline-none hover:border-line-strong focus-visible:ring-2 focus-visible:ring-accent">
              <img src={projectFileUrl(dir, rel)} alt={rel.split('/').pop()} onError={() => setCleared(true)} className="h-16 w-auto object-cover" draggable={false} />
            </button>
          ))}
        </div>
      )}
      <Dialog open={open !== null} onClose={() => setOpen(null)} width={1100} title={open?.split('/').pop() ?? ''} description="Frames Made Studio took after the edit">
        {open && <img src={projectFileUrl(dir, open)} alt={open.split('/').pop()} className="max-h-[70vh] w-full object-contain" />}
      </Dialog>
    </div>
  )
}

const Session = memo(function Session({ session, latest, dir, onResend, onFix, onReview }: { session: AgentSession; latest: boolean; dir: string; onResend: (s: AgentSession, text?: string) => void; onFix: () => void; onReview: (s: AgentSession, images: string[]) => void }) {
  const busy = useWork((w) => w.busy)
  const who = useApp((s) => s.editors?.find((e) => e.id === session.editorId)?.name) ?? (session.agent === 'claude' ? 'Claude' : 'Codex')
  const running = session.status === 'running'
  const [now, setNow] = useState(Date.now())
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [running])
  const logs = session.events.filter((e) => e.t === 'log')
  const statuses = session.events.filter((e) => e.t === 'status')
  const allow = async (rule: string) => {
    if (await attempt(() => api('agent.allow', { projectId: session.projectId, rule }).then(() => true), 'Permission not saved')) {
      onResend(session, `You may now run: ${rule}. Continue the task.`)
    }
  }
  const undo = async () => {
    if (await attempt(() => api('checkpoints.restore', { projectId: session.projectId, sha: session.beforeSha! }).then(() => true), 'Undo failed')) toast.success('Revision undone', { description: 'The agent’s version is still in Revisions.' })
  }
  return (
    <article className="flex flex-col gap-1.5 border-b border-line px-3 py-3" data-session={session.status}>
      {session.events.map((e, i) => {
        if (e.t === 'user') return (
          <div key={i} className="ml-6 rounded-[12px] rounded-tr-[4px] bg-raised/80 px-3 py-2">
            <div className="mb-1 flex items-center gap-1.5 text-2xs text-fg-3">
              <span>{ROLES[e.role].label}</span><span>·</span><span data-testid="session-editor">{who}</span>
              {(e.range || e.time !== null) && <button type="button" onClick={() => seek(e.range ? e.range[0] : e.time!)} className="tnum rounded-sm bg-accent-soft px-1 font-mono text-accent">{e.range ? `${timecode(e.range[0])}–${timecode(e.range[1])}` : timecode(e.time!)}</button>}
            </div>
            <p className="selectable whitespace-pre-wrap">{e.text}</p>
            {e.attachments.length + (e.folders?.length ?? 0) > 0 && <p className="mt-1 truncate text-2xs text-fg-3">{[...(e.folders ?? []).map(folderLabel), ...e.attachments.map((a) => a.split('/').pop())].join(', ')}</p>}
          </div>
        )
        if (e.t === 'text') return <p key={e.id} data-testid="agent-text" className="selectable py-0.5 whitespace-pre-wrap">{rich(e.text)}</p>
        if (e.t === 'thinking') return (
          <details key={e.id} className="text-xs text-fg-3"><summary className="flex cursor-default list-none items-center gap-1.5"><Brain size={13} />Reasoning</summary><p className="selectable mt-1 border-l border-line pl-3 whitespace-pre-wrap">{e.text}</p></details>
        )
        if (e.t === 'tool') return <Tool key={e.id} e={e} />
        if (e.t === 'denied') return (
          <div key={e.id} className="rounded-md border border-line-strong p-2.5">
            <p className="flex items-center gap-1.5 font-medium"><ShieldAlert size={14} className="text-warn" />Blocked: needs your approval</p>
            <p className="selectable mt-1 font-mono text-2xs break-all text-fg-2">{e.rule}</p>
            <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" disabled={!!busy || !latest} onClick={() => void allow(e.rule)}>Allow for this project and continue</Button></div>
            <p className="mt-1.5 text-2xs text-fg-3">Leave it blocked if you do not recognise it. Nothing was run.</p>
          </div>
        )
        if (e.t === 'files') return e.files.length ? (
          <div key={i} className="rounded-sm border border-line" data-testid="changed-files">
            <div className="flex h-7 items-center gap-2 border-b border-line px-2 text-xs"><FileDiff size={13} className="text-fg-3" /><span className="flex-1">{e.files.length} {e.files.length === 1 ? 'file' : 'files'} changed</span>
              {latest && <Button size="sm" variant="ghost" icon={Undo2} disabled={!!busy} onClick={() => void undo()}>Undo revision</Button>}</div>
            <ul className="selectable max-h-32 overflow-auto px-2 py-1">{e.files.map((f) => <li key={f.path} className="flex gap-2 font-mono text-2xs"><span className="flex-1 truncate">{f.path}</span><span className={f.change === 'deleted' ? 'text-bad' : f.change === 'added' ? 'text-ok' : 'text-fg-3'}>{f.change}</span></li>)}</ul>
          </div>
        ) : <p key={i} className="text-2xs text-fg-3">No files changed.</p>
        if (e.t === 'validation') return (
          <div key={i} className="flex items-center gap-2 text-xs" data-testid="validation-chip">
            {e.ok ? <Check size={13} className="text-ok" /> : <CircleX size={13} className="text-bad" />}
            <span>{e.ok ? `Validation passed${e.warnings ? ` with ${e.warnings} ${e.warnings === 1 ? 'warning' : 'warnings'}` : ''}` : `Validation found ${e.errors} ${e.errors === 1 ? 'error' : 'errors'}`}</span>
            {!e.ok && latest && <Button size="sm" disabled={!!busy} onClick={() => onResend(session, 'Run hyperframes check, then fix every error it reports.')}>Fix errors</Button>}
          </div>
        )
        if (e.t === 'review') {
          const last = session.events.findLastIndex((x) => x.t === 'review')
          return <Review key={i} e={e} dir={dir} canFix={latest && i === last && e.images.length > 0 && !running} onFix={() => onReview(session, e.images)} />
        }
        if (e.t === 'error') return (
          <div key={i} role="alert" className="rounded-md border border-line-strong p-2.5">
            <p className="flex items-start gap-1.5 text-bad"><CircleAlert size={14} className="mt-0.5 shrink-0" /><span className="selectable whitespace-pre-wrap">{e.text}</span></p>
            {e.hint && <p className="selectable mt-1.5 text-xs text-fg-2">{e.hint}</p>}
          </div>
        )
        return null
      })}
      <div className="flex min-h-6 items-center gap-2 text-2xs text-fg-3" role="status">
        {running ? <><LoaderCircle size={12} className="spin" /><span className="truncate">{(statuses.at(-1) as { text: string } | undefined)?.text ?? 'Working'}</span><span className="tnum ml-auto">{duration(now - new Date(session.startedAt).getTime())}</span></> : <>
          <span className="capitalize">{session.status}</span><span>·</span><span className="tnum">{duration(session.durationMs)}</span>
          {session.events.filter((e) => e.t === 'usage').slice(-1).map((e) => e.t === 'usage' && <span key="u" className="tnum" title="Tokens as reported by the agent CLI">· {(e.input + e.cached).toLocaleString('en-GB')} in / {e.output.toLocaleString('en-GB')} out tokens</span>)}
          <span className="flex-1" />
          {latest && session.role === 'qa' && session.status === 'completed' && <Button size="sm" variant="primary" icon={Wrench} disabled={!!busy} onClick={onFix}>Fix what it found</Button>}
          {latest && session.status === 'failed' && <Button size="sm" variant="ghost" icon={RotateCcw} disabled={!!busy} onClick={() => onResend(session)}>Retry</Button>}
          {latest && session.status !== 'completed' && <Button size="sm" variant="ghost" icon={FastForward} disabled={!!busy} onClick={() => onResend(session, 'Continue the previous task from where it stopped. Check the current files first.')}>Continue</Button>}
        </>}
      </div>
      {logs.length > 0 && <details className="text-2xs text-fg-3"><summary className="cursor-default">Technical log ({logs.length})</summary><pre className="selectable mt-1 max-h-40 overflow-auto bg-chrome p-2 font-mono whitespace-pre-wrap">{logs.map((l) => (l as { text: string }).text).join('\n')}</pre></details>}
    </article>
  )
})

function Presets({ draft }: { draft: string }) {
  const business = useBusiness()
  const [presets, setPresets] = useState<PromptPreset[]>([])
  const load = () => void api('presets.list').then(setPresets)
  useEffect(load, [])
  return <Menu align="start" trigger={<button type="button" aria-label="Prompt presets" title="Prompt presets" className="inline-flex size-6.5 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"><Bookmark size={15} strokeWidth={1.75} /></button>}
    items={[
      ...[WHOLE, ...STARTERS].map((s) => ({ label: s.label, onSelect: () => { localStorage.setItem('role', s.role); window.dispatchEvent(new CustomEvent('studio:role', { detail: s.role })); useWork.setState({ draft: plainPrompt(s.text, business) }) } })),
      ...(presets.length ? ['separator' as const] : []),
      ...presets.map((p) => ({ label: p.title, onSelect: () => useWork.setState({ draft: p.text }) })),
      'separator',
      { label: 'Save this prompt as a preset', disabled: !draft.trim(), onSelect: () => void attempt(() => api('presets.save', { title: draft.trim().slice(0, 48), text: draft })).then(load) },
      ...presets.map((p) => ({ label: `Delete “${p.title}”`, danger: true, onSelect: () => void api('presets.remove', { id: p.id }).then(load) }))
    ]} />
}

/** Which starter each step of the path loads; the last step sends the review's findings back. */
const STEP_STARTER: Record<Exclude<PathStep['id'], 'fix'>, Starter> = {
  analyse: STARTERS[0], direction: STARTERS[1], storyboard: STARTERS[2], build: STARTERS[3], review: STARTERS[4]
}

/** Where this video is on the road from brief to delivery, and the next step one click away. */
function Path({ project, built, onFix }: { project: Project; built: boolean; onFix: () => void }) {
  const business = useBusiness()
  const sessions = useWork((s) => s.sessions)
  const version = useWork((s) => s.version)
  const logging = useWork((s) => s.footage?.running ?? false)
  const [progress, setProgress] = useState<StudioProgress | null>(null)
  const speech = useWork((s) => !!s.footage?.logs.some((l) => l.speech && l.wordsFile))
  const [assembling, setAssembling] = useState(false)
  const last = sessions?.at(-1)?.status
  useEffect(() => { void api('studio.progress', { projectId: project.id }).then(setProgress, () => {}) }, [project.id, sessions?.length, version, last])
  if (!progress) return null
  const steps = pathSteps({ ...progress, built })
  const next = steps.find((s) => !s.done)
  const load = (step: PathStep) => {
    if (step.id === 'fix') return onFix()
    const starter = STEP_STARTER[step.id]
    compose(plainPrompt(starter.text, business), { role: starter.role, range: null })
  }
  const busy = !!useWork.getState().busy
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3" data-testid="path">
      <ol className="flex shrink-0 items-center" aria-label="Steps to a finished video">
        {steps.map((step) => (
          <li key={step.id}>
            <Tip label={`${step.label}${step.done ? ' · done' : step === next ? ' · next' : ''}. Click to load this step.`}>
              <button type="button" aria-label={`${step.label}${step.done ? ', done' : ''}`} data-step={step.id} data-done={step.done}
                onClick={() => load(step)} className="group flex h-6 w-5.5 items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <span className={cx('h-1 w-4 rounded-full transition-colors duration-100', step.done ? 'bg-ok/80' : step === next ? 'bg-accent' : 'bg-fg-4/40 group-hover:bg-fg-4')} />
              </button>
            </Tip>
          </li>
        ))}
      </ol>
      <span className="min-w-0 flex-1 truncate text-2xs text-fg-3" role="status">
        {logging ? <span className="inline-flex items-center gap-1"><LoaderCircle size={11} className="spin" />Logging the footage</span>
          : next ? <>Next: <span className="text-fg-2">{next.id === 'fix' ? `fix ${progress.openIssues} review ${progress.openIssues === 1 ? 'note' : 'notes'}` : STEP_STARTER[next.id].label.toLowerCase()}</span></> : business ? 'Ready for client review' : 'Ready for review'}
      </span>
      {speech && !built && !logging && (
        <Tip label="Cuts the talking footage to its words without AI: pauses, fillers and retakes out, music under. Then the editor builds on it.">
          <Button size="sm" variant="secondary" busy={assembling} disabled={busy} data-testid="rough-assembly" onClick={async () => {
            setAssembling(true); await roughAssembly(project.id); setAssembling(false)
          }}>Rough assembly</Button>
        </Tip>
      )}
      {speech && built && !logging && !progress.captions && (
        <Tip label="Word-timed captions from the logged speech, in the brand's font and colour, inside the safe area. No AI.">
          <Button size="sm" variant="secondary" disabled={busy} data-testid="path-captions" onClick={() => window.dispatchEvent(new CustomEvent('studio:captions'))}>Captions</Button>
        </Tip>
      )}
      {next && <Button size="sm" variant={sessions?.length ? 'secondary' : 'primary'} disabled={busy} data-testid="path-next" onClick={() => load(next)}>{next.id === 'fix' ? 'Fix notes' : next.label}</Button>}
    </div>
  )
}

/** One-click instructions a professional editor gives most often; they fill the composer, never send. */
function QuickEdits({ built, moment }: { built: boolean; moment: boolean }) {
  const business = useBusiness()
  const footage = useWork((s) => s.footage)
  const music = useWork((s) => !!s.beats)
  const edits = quickEdits({ business, moment, built, music, speech: !!footage?.logs.some((l) => l.speech), footage: !!footage?.logs.some((l) => l.kind === 'video') })
  if (!edits.length) return null
  return (
    <div className="no-scrollbar -mx-0.5 mb-1.5 flex gap-1 overflow-x-auto px-0.5 [mask-image:linear-gradient(to_right,transparent,black_6px,black_calc(100%-28px),transparent)]" data-testid="quick-edits" aria-label={moment ? 'Quick edits for this moment' : 'Quick edits'}>
      {edits.map((q) => (
        <Tip key={q.id} label={q.hint} side="top">
          <button type="button" data-quick={q.id} onClick={() => compose(q.text, { role: q.role })}
            className="h-6 shrink-0 rounded-full border border-line px-2.5 text-2xs whitespace-nowrap text-fg-2 transition-colors duration-100 hover:border-line-strong hover:bg-hover hover:text-fg active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-accent outline-none">
            {q.label}
          </button>
        </Tip>
      ))}
    </div>
  )
}

export function AgentPanel({ project }: { project: Project }) {
  const business = useBusiness()
  const { sessions, busy, draft, attachments, folders, time, range, projectId } = useWork()
  const [dropping, setDropping] = useState(false)
  const { settings, agents } = useApp()
  const editors = useApp((s) => s.editors) ?? []
  const [choice, setChoice] = useState<string | null>(localStorage.getItem(`editor:${project.id}`))
  const editorId = preferredEditor(editors, choice, settings!.defaultEditor)
  const editor: Editor | undefined = editors.find((e) => e.id === editorId)
  const agent: AgentId = editor ? editor.provider : 'manual'
  const [signing, setSigning] = useState<Editor | null>(null)
  const [role, setRole] = useState<RoleId>((localStorage.getItem('role') as RoleId) || 'editor')
  const pickEditor = (id: string) => {
    setChoice(id)
    localStorage.setItem(`editor:${project.id}`, id)
    const next = editors.find((e) => e.id === id)
    if (next) { setRole(next.role); localStorage.setItem('role', next.role) }
  }
  const [useTime, setUseTime] = useState(false)
  const [resume, setResume] = useState(true)
  const [consent, setConsent] = useState<AgentRequest | null>(null)
  const [handoff, setHandoff] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const { refs, styles, styleId, setStyle, choose, picker } = useReferences(project)
  const recall = useRef(-1)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const input = useRef<HTMLTextAreaElement>(null)

  const info = agents.find((a) => a.id === agent)
  // A saved model the installed CLI no longer lists falls back to its first one.
  const model = !editor ? '' : agent === 'claude' ? editor.model || 'sonnet' : (info?.models.some((m) => m.id === editor.model) ? editor.model : info?.models[0]?.id ?? '')
  const efforts = info?.models.find((m) => m.id === model)?.efforts ?? ['low', 'medium', 'high']
  const effort = editor?.effort ?? ''
  const saveEditor = (patch: Partial<Pick<Editor, 'model' | 'effort'>>) => editor &&
    void attempt(() => api('editors.update', { id: editor.id, ...patch }), 'Not saved').then(() => useApp.getState().loadEditors())
  const running = sessions?.find((s) => s.status === 'running')
  // Something is built once an editor has changed the composition, or the project has moved past planning.
  const built = !['brief', 'planning', 'generating'].includes(project.status) || !!sessions?.some((s) => s.status === 'completed' && s.events.some((e) => e.t === 'files' && e.files.some((f) => isCompositionEdit(f.path))))
  // Plan limits belong to an account: show this editor's, and point to one with room when it is nearly out.
  const now = Date.now()
  const peak = editor?.signedIn ? peakUse(editor.usage, now) : null
  const summary = editor ? usageSummary(editor.usage, now) : null
  const roomier = peak !== null && peak >= NEAR_LIMIT && !running ? roomiestEditor(editors, editorId, now) : null

  // Pausing the preview is the natural way to point at a moment, so it attaches the timestamp.
  useEffect(() => useWork.subscribe((s, previous) => { if (previous.playing && !s.playing && s.time > 0.05) setUseTime(true) }), [])
  useEffect(() => { const on = (e: Event) => setRole((e as CustomEvent<RoleId>).detail); window.addEventListener('studio:role', on); return () => window.removeEventListener('studio:role', on) }, [])
  // A quick edit, a path step or a clip action filled the composer: put the caret at the end, ready to add detail.
  useEffect(() => {
    const on = () => requestAnimationFrame(() => { const el = input.current; if (!el) return; el.focus(); el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight })
    window.addEventListener('studio:compose', on)
    return () => window.removeEventListener('studio:compose', on)
  }, [])
  useEffect(() => { sessionStorage.setItem(`draft:${projectId}`, draft) }, [draft, projectId])
  useLayoutEffect(() => { if (sessions?.length && pinned.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight }, [sessions])

  const request = (text: string, over: Partial<AgentRequest> = {}): AgentRequest => ({
    projectId: project.id, agent, editorId: editor?.id ?? null, model, effort: efforts.includes(effort) ? effort : '', role, text,
    time: !range && useTime ? Math.round(time * 1000) / 1000 : null, range, attachments: attachments.map((a) => a.relPath), resume, ...over
  })

  const submit = async (req: AgentRequest, clear: boolean) => {
    if (req.agent === 'manual') {
      const result = await attempt(() => api('agent.handoff', req), 'Could not prepare the handoff')
      if (result) setHandoff(result.prompt)
      return
    }
    if (!useApp.getState().settings!.consent[req.agent]) return setConsent(req)
    setSending(true)
    pinned.current = true
    const sent = await attempt(() => api('agent.send', req), 'Not sent')
    setSending(false)
    if (!sent) return
    if (clear) { useWork.setState({ draft: '', attachments: [], folders: [] }); setUseTime(false); recall.current = -1 }
    await useWork.getState().loadHistory()
  }
  const send = () => { if (draft.trim() && !busy && !sending) void submit(request(draft.trim(), { folders }), true) }
  // A version just made (W2): its reflow brief fills the composer, and goes to the editor when asked to.
  const editorsLoaded = editors.length > 0
  useEffect(() => {
    const raw = sessionStorage.getItem(VERSION_BRIEF(project.id))
    if (!raw || (!editorsLoaded && agent !== 'manual')) return
    sessionStorage.removeItem(VERSION_BRIEF(project.id))
    const brief = JSON.parse(raw) as { text: string; send: boolean }
    compose(brief.text, { role: 'editor', range: null })
    if (brief.send && agent !== 'manual') void submit(request(brief.text, { role: 'editor', time: null, range: null, attachments: [], resume: false }), true)
  }, [project.id, editorsLoaded, agent])
  const resend = (s: AgentSession, text?: string) => {
    const user = s.events.find((e) => e.t === 'user') as Extract<AgentEvent, { t: 'user' }> | undefined
    const same = editors.find((e) => e.id === s.editorId)
    void submit(request(text ?? s.prompt, {
      ...(same ? { agent: same.provider, editorId: same.id, model: s.model, effort: s.effort } : {}), role: s.role, resume: !!text,
      time: user?.time ?? null, range: user?.range ?? null, attachments: user?.attachments ?? [], folders: user?.folders ?? []
    }), false)
  }
  const prompts = (sessions ?? []).map((s) => s.prompt).reverse()
  // The frames go back to the same editor's conversation, the way the automatic round sends them.
  const sendReview = (s: AgentSession, images: string[]) => {
    const same = editors.find((e) => e.id === s.editorId)
    const provider = same?.provider ?? agent
    if (provider === 'manual') return
    void submit(request(reviewPrompt(images, provider), {
      ...(same ? { agent: same.provider, editorId: same.id, model: s.model, effort: s.effort } : {}),
      role: 'revision', resume: true, review: true, time: null, range: null, attachments: images
    }), false)
  }
  // A review only helps once its findings are fixed: send the open issues straight back as one revision.
  const fixIssues = async () => {
    const qa = await attempt(() => api('qa.get', { projectId: project.id }), 'Could not read the review')
    const open = qa?.issues.filter((i) => !i.done) ?? []
    if (!qa) return
    if (!open.length) return void toast.success('Nothing open in the review', { description: 'studio/QA.md has no unticked problems.' })
    void submit(request(`Fix these problems from the quality review, worst first, with the smallest change that fully solves each. Tick each one ("- [x]") in studio/QA.md as you fix it.\n${open.map((i) => `- ${i.time !== null ? `${timecode(i.time)} ` : ''}${issueText(i.text, business)}`).join('\n')}`,
      { role: 'revision', time: null, range: null, attachments: [], resume: true }), false)
  }

  return (
    <div className="@container flex h-full min-h-0 flex-col" data-testid="agent-panel">
      <div className="flex shrink-0 flex-col gap-2 border-b border-line p-2">
        <div className="flex items-center gap-1.5">
          <EditorPicker compact value={editorId} onChange={pickEditor} disabled={!!running} />
          {/* Model, effort and memory live behind one quiet control: set once, rarely touched. */}
          {agent !== 'manual' && <Menu trigger={
            <button type="button" data-testid="model-menu" aria-label="Model and effort" title="Model, reasoning effort and memory"
              className="flex h-7 max-w-[50%] min-w-0 items-center gap-1 rounded-[8px] px-2 text-xs text-fg-3 transition-colors duration-100 hover:bg-hover hover:text-fg">
              <span className="truncate @max-[340px]:hidden">{(info?.models.find((m) => m.id === model)?.label ?? 'Model').replace(/\s*\(latest\)/i, '')}{efforts.includes(effort) ? ` · ${effort}` : ''}</span>
              <ChevronDown size={12} className="shrink-0" />
            </button>}
            items={[
              ...(info?.models ?? []).map((m) => ({ label: m.label, icon: m.id === model ? Check : undefined, onSelect: () => saveEditor({ model: m.id }) })),
              'separator' as const,
              ...efforts.map((v) => ({ label: `Effort: ${v}`, icon: v === effort ? Check : undefined, onSelect: () => saveEditor({ effort: v }) })),
              'separator' as const,
              { label: 'Remember earlier instructions', icon: resume ? Check : undefined, onSelect: () => setResume(!resume) }
            ]} />}
          {editor && !editor.signedIn && editor.managed && <Button size="sm" variant="primary" onClick={() => setSigning(editor)}>Sign in</Button>}
        </div>
        {editor && !editor.signedIn && !editor.managed && <p className="text-2xs text-warn">This editor uses this computer’s sign-in, which is not ready. Run “{editor.provider === 'claude' ? 'claude auth login' : 'codex login'}” in a terminal, or add an editor with its own sign-in.</p>}
        {summary && agent !== 'manual' && peak !== null && peak >= NEAR_LIMIT && (
          <div className={cx('tnum flex items-center gap-2 px-0.5 text-2xs', peak !== null && peak >= NEAR_LIMIT ? 'text-warn' : 'text-fg-4')} data-testid="editor-limits">
            <span className="truncate">Limits used: {summary}{peak !== null && peak >= 1 ? ' · limit reached' : ''}</span>
            <span className="ml-auto hidden shrink-0 @md:inline">{editor?.usage.checkedAt ? `read ${ago(editor.usage.checkedAt)}` : ''}</span>
          </div>
        )}
        {roomier && (
          <div className="flex items-center gap-2 rounded-sm border border-warn/40 bg-warn/10 px-2 py-1 text-2xs" role="status">
            <span className="min-w-0 flex-1">{editor!.name} is nearly out. {roomier.name} has {usageSummary(roomier.usage, now) ? `more room (${usageSummary(roomier.usage, now)})` : 'room'}.</span>
            <Button size="sm" onClick={() => pickEditor(roomier.id)}>Use {roomier.name}</Button>
          </div>
        )}
      </div>

      {agent !== 'manual' && <Path project={project} built={built} onFix={() => void fixIssues()} />}

      <div ref={scroller} className="min-h-0 flex-1 overflow-auto" aria-live="polite"
        onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
        {sessions === null || refs === null ? <div className="space-y-2 p-3"><div className="skeleton h-14 rounded-md" /><div className="skeleton h-7 rounded-sm" /></div>
          : !sessions.length ? <ReferenceBoard refs={refs} styles={styles} styleId={styleId} onStyle={setStyle} onChoose={choose} />
          : sessions.map((s, i) => <Session key={s.id} session={s} latest={i === sessions.length - 1} dir={project.dir} onResend={resend} onFix={fixIssues} onReview={sendReview} />)}
      </div>

      <div className="shrink-0 p-2.5 pt-2">
        {refs && !!sessions?.length && <ReferenceStrip refs={refs} styles={styles} styleId={styleId} onStyle={setStyle} onChoose={choose} />}
        {!running && !draft.trim() && agent !== 'manual' && <QuickEdits built={built} moment={!!range || useTime} />}
        {/* Files and folders dropped here (from File Explorer or the asset library) are copied into the project and attached. */}
        <div data-testid="prompt-box" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true) } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false) }}
          onDrop={(e) => { e.preventDefault(); setDropping(false); void importAndAttach(projectId, droppedPaths(e.dataTransfer.files), useWork.getState()) }}
          className={cx('rounded-[12px] border border-[var(--glass-edge)] bg-field shadow-[inset_0_1px_0_var(--glass-top)] transition-[border-color,box-shadow] duration-100 focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-ring)]', dropping && 'border-accent bg-accent-soft')}>
          {(attachments.length > 0 || folders.length > 0 || range || useTime) && (
            <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto px-2 pt-2" data-testid="context-chips">
              {range ? <Chip icon={Clock} label={`${timecode(range[0])}–${timecode(range[1])}`} onRemove={() => useWork.setState({ range: null })} />
                : useTime && <Chip icon={Clock} label={`At ${timecode(time)}`} onRemove={() => setUseTime(false)} />}
              {folders.map((f) => <Chip key={f.files[0].relPath} icon={Folder} label={folderLabel(f)} onRemove={() => useWork.setState({ folders: folders.filter((x) => x !== f) })} />)}
              {attachments.map((a) => <Chip key={a.relPath} icon={Paperclip} label={a.relPath.split('/').pop()!} image={a.url} onRemove={() => useWork.setState({ attachments: attachments.filter((x) => x !== a) })} />)}
            </div>
          )}
          <Textarea ref={input} aria-label="Instruction for the agent" rows={2} value={draft} placeholder="Tell the editor what to do"
            onChange={(e) => { useWork.setState({ draft: e.target.value }); recall.current = -1 }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send() }
              if (e.key === 'Escape') e.currentTarget.blur()
              if ((e.key === 'ArrowUp' && (!draft || recall.current >= 0)) || (e.key === 'ArrowDown' && recall.current >= 0)) {
                e.preventDefault()
                recall.current = Math.max(-1, Math.min(prompts.length - 1, recall.current + (e.key === 'ArrowUp' ? 1 : -1)))
                useWork.setState({ draft: recall.current < 0 ? '' : prompts[recall.current] })
              }
            }}
            className="!resize-none !border-0 !bg-transparent !shadow-none !backdrop-blur-none" />
          <div className="flex items-center gap-1 px-1.5 pb-1.5">
            <IconButton label={useTime ? 'Remove timestamp' : 'Reference the current timestamp'} icon={Clock} active={useTime || !!range} disabled={!!range} onClick={() => setUseTime(!useTime)} />
            <IconButton label="Attach project files" icon={Paperclip} onClick={async () => {
              await importAndAttach(projectId, await api('dialog.files', { title: 'Choose files to import and attach' }), useWork.getState())
            }} />
            <IconButton label="Attach a folder" icon={FolderPlus} onClick={async () => {
              const folder = await api('dialog.folder', { title: 'Choose a folder to import and attach' })
              if (folder) await importAndAttach(projectId, [folder], useWork.getState())
            }} />
            <Presets draft={draft} />
            {agent !== 'manual' && <Select label="Role" className="w-fit !h-6 !rounded-full !border-transparent !bg-transparent !px-2 !text-2xs !text-fg-3 !shadow-none hover:!bg-hover" value={role} options={(Object.keys(ROLES) as RoleId[]).map((value) => ({ value, label: ROLES[value].label }))} onChange={(v) => { setRole(v); localStorage.setItem('role', v) }} />}
            <span className="flex-1" />
            {running ? <Button icon={Square} onClick={() => void attempt(() => api('agent.stop', { projectId }))}>Stop</Button>
              : <Button variant="primary" icon={agent === 'manual' ? Copy : ArrowUp} busy={sending} disabled={!draft.trim() || !!busy || (agent !== 'manual' && (info?.available === false || !editor?.signedIn))} onClick={send} title={agent === 'claude' || agent === 'codex' ? `Ctrl+Enter · sent to ${agent === 'claude' ? 'Anthropic' : 'OpenAI'} with the files it reads` : 'Ctrl+Enter'}>{agent === 'manual' ? 'Prepare handoff' : 'Send'}</Button>}
          </div>
        </div>
        {agent === 'codex' && EDIT_ROLES.includes(role) && busy !== 'render' && <p className="mt-1.5 truncate px-1 text-2xs text-fg-3" data-testid="edit-routing-note" title="Video edits start on a Claude editor when you have one. Pick any editor at the top of this panel.">Video edits are set to go to Claude. Using ChatGPT for this edit.</p>}
        {(busy === 'render' || agent === 'manual') && <p className="mt-1.5 truncate px-1 text-2xs text-fg-4">{busy === 'render' ? 'Editing is paused while this project renders.' : 'Nothing is sent. You paste the prompt where you choose.'}</p>}
      </div>

      {picker}
      <SignInDialog editor={signing} onClose={() => setSigning(null)} />
      <Dialog open={!!consent} onClose={() => setConsent(null)} title={`Send project content to ${consent?.agent === 'claude' ? 'Anthropic' : 'OpenAI'}?`}
        footer={<><Button variant="ghost" onClick={() => setConsent(null)}>Cancel</Button><Button variant="primary" onClick={async () => {
          const req = consent!
          await useApp.getState().saveSettings({ consent: { ...useApp.getState().settings!.consent, [req.agent]: true } })
          setConsent(null)
          await submit(req, req.text === useWork.getState().draft.trim())
        }}>Allow and send</Button></>}>
        <ul className="list-disc space-y-1.5 pl-4 text-fg-2">
          <li>The {consent?.agent === 'claude' ? 'Claude Code' : 'Codex'} agent can read files in the project folder, including the brief, compositions, attached frames and imported media it opens.</li>
          <li>It runs under your own {consent?.agent === 'claude' ? 'Claude plan' : 'ChatGPT plan'} and its data settings.</li>
          <li>Do not continue if an agreement forbids AI processing of this material.</li>
          <li>You can withdraw this in Settings.</li>
        </ul>
      </Dialog>
      <Dialog open={handoff !== null} onClose={() => { setHandoff(null); void useWork.getState().refresh() }} width={640} title="Manual handoff" description="Run this in any agent opened in the project folder. A checkpoint was saved."
        footer={<>
          <Button onClick={() => void attempt(() => api('shell.openPath', { path: project.dir }))}>Open project folder</Button>
          <Button onClick={async () => { await attempt(() => api('checkpoints.create', { projectId, label: `Manual handoff: ${draft}`.slice(0, 120) }), 'Not saved'); setHandoff(null); useWork.setState((w) => ({ version: w.version + 1, ready: false })); await useWork.getState().refresh() }}>I applied the changes</Button>
          <Button variant="primary" icon={Copy} onClick={() => void navigator.clipboard.writeText(handoff!).then(() => toast.success('Prompt copied'))}>Copy prompt</Button>
        </>}>
        <pre className="selectable rounded-sm bg-chrome p-3 font-mono text-2xs whitespace-pre-wrap">{handoff}</pre>
      </Dialog>
    </div>
  )
}

const Chip = ({ icon: Icon, label, image, onRemove }: { icon: typeof Clock; label: string; image?: string | null; onRemove: () => void }) => (
  <span className="tnum flex h-5.5 max-w-48 items-center gap-1 rounded-sm bg-raised pr-0.5 pl-1.5 text-2xs text-fg-2">
    {image ? <img src={image} alt="" className="size-4 rounded-[2px] object-cover" /> : <Icon size={11} />}
    <span className="truncate">{label}</span>
    <button type="button" aria-label={`Remove ${label}`} onClick={onRemove} className="inline-flex size-4.5 items-center justify-center rounded-[3px] hover:bg-hover"><X size={11} /></button>
  </span>
)
