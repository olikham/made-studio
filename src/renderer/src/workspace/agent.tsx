import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  ArrowUp, Bookmark, Brain, Check, ChevronRight, CircleAlert, CircleX, Clock, Copy, FileDiff, FileText, LoaderCircle,
  Paperclip, Pencil, RotateCcw, Search, ShieldAlert, Square, Terminal, Undo2, Wrench, X, FastForward, BookOpen
} from 'lucide-react'
import { ROLES, type AgentEvent, type AgentId, type AgentRequest, type AgentSession, type Editor, type Project, type PromptPreset, type RoleId } from '@shared/types'
import { ago, api, attempt, cx, duration, timecode, useApp } from '../lib'
import { NEAR_LIMIT, peakUse, roomiestEditor, usageSummary } from '@shared/limits'
import { Button, Dialog, IconButton, Menu, Select, Textarea } from '../ui'
import { EditorPicker, editorStatus, MANUAL, Monogram, preferredEditor, SignInDialog, UsageBadge } from '../editors'
import { seek, useWork } from './store'

const STARTERS: { label: string; role: RoleId; text: string }[] = [
  { label: 'Analyse the brief and footage', role: 'director', text: 'Analyse the brief and the imported material. Report the content structure, main message, hook, target audience, editing opportunities, assets we still need, suitable motion graphics and likely production problems. Save it to studio/ANALYSIS.md. Do not edit the composition.' },
  { label: 'Write the creative direction', role: 'director', text: 'Write a creative plan to studio/DIRECTION.md: visual identity, typography, colour palette, motion principles, pacing, sound design and scene progression. Do not edit the composition.' },
  { label: 'Draft a storyboard', role: 'storyboard', text: 'Draft a storyboard for this video in studio/STORYBOARD.md, one section per scene, filling the target duration. Do not edit the composition.' },
  { label: 'Build the first cut', role: 'motion', text: 'Build the first cut of this video from the brief (and studio/STORYBOARD.md if present), using the imported assets where they fit. Fill the target duration, then run hyperframes check and fix errors.' },
  { label: 'Quality review', role: 'qa', text: 'Review the current video for pacing, hierarchy, safe areas, clipping, contrast and audio sync. Use snapshots. Record every problem in studio/QA.md with its timestamp. Do not edit composition files.' }
]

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

const Session = memo(function Session({ session, latest, onResend }: { session: AgentSession; latest: boolean; onResend: (s: AgentSession, text?: string) => void }) {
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
          <div key={i} className="rounded-md bg-raised px-2.5 py-2">
            <div className="mb-1 flex items-center gap-1.5 text-2xs text-fg-3">
              <span>{ROLES[e.role].label}</span><span>·</span><span data-testid="session-editor">{who}</span>
              {(e.range || e.time !== null) && <button type="button" onClick={() => seek(e.range ? e.range[0] : e.time!)} className="tnum rounded-sm bg-accent-soft px-1 font-mono text-accent">{e.range ? `${timecode(e.range[0])}–${timecode(e.range[1])}` : timecode(e.time!)}</button>}
            </div>
            <p className="selectable whitespace-pre-wrap">{e.text}</p>
            {e.attachments.length > 0 && <p className="mt-1 truncate text-2xs text-fg-3">{e.attachments.map((a) => a.split('/').pop()).join(', ')}</p>}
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
          {latest && session.status === 'failed' && <Button size="sm" variant="ghost" icon={RotateCcw} disabled={!!busy} onClick={() => onResend(session)}>Retry</Button>}
          {latest && session.status !== 'completed' && <Button size="sm" variant="ghost" icon={FastForward} disabled={!!busy} onClick={() => onResend(session, 'Continue the previous task from where it stopped. Check the current files first.')}>Continue</Button>}
        </>}
      </div>
      {logs.length > 0 && <details className="text-2xs text-fg-3"><summary className="cursor-default">Technical log ({logs.length})</summary><pre className="selectable mt-1 max-h-40 overflow-auto bg-chrome p-2 font-mono whitespace-pre-wrap">{logs.map((l) => (l as { text: string }).text).join('\n')}</pre></details>}
    </article>
  )
})

function Presets({ draft }: { draft: string }) {
  const [presets, setPresets] = useState<PromptPreset[]>([])
  const load = () => void api('presets.list').then(setPresets)
  useEffect(load, [])
  return <Menu align="start" trigger={<button type="button" aria-label="Prompt presets" title="Prompt presets" className="inline-flex size-6.5 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"><Bookmark size={15} strokeWidth={1.75} /></button>}
    items={[
      ...STARTERS.map((s) => ({ label: s.label, onSelect: () => { localStorage.setItem('role', s.role); window.dispatchEvent(new CustomEvent('studio:role', { detail: s.role })); useWork.setState({ draft: s.text }) } })),
      ...(presets.length ? ['separator' as const] : []),
      ...presets.map((p) => ({ label: p.title, onSelect: () => useWork.setState({ draft: p.text }) })),
      'separator',
      { label: 'Save this prompt as a preset', disabled: !draft.trim(), onSelect: () => void attempt(() => api('presets.save', { title: draft.trim().slice(0, 48), text: draft })).then(load) },
      ...presets.map((p) => ({ label: `Delete “${p.title}”`, danger: true, onSelect: () => void api('presets.remove', { id: p.id }).then(load) }))
    ]} />
}

export function AgentPanel({ project }: { project: Project }) {
  const { sessions, busy, draft, attachments, time, range, projectId } = useWork()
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
  // Plan limits belong to an account: show this editor's, and point to one with room when it is nearly out.
  const now = Date.now()
  const peak = editor?.signedIn ? peakUse(editor.usage, now) : null
  const summary = editor ? usageSummary(editor.usage, now) : null
  const roomier = peak !== null && peak >= NEAR_LIMIT && !running ? roomiestEditor(editors, editorId, now) : null

  // Pausing the preview is the natural way to point at a moment, so it attaches the timestamp.
  useEffect(() => useWork.subscribe((s, previous) => { if (previous.playing && !s.playing && s.time > 0.05) setUseTime(true) }), [])
  useEffect(() => { const on = (e: Event) => setRole((e as CustomEvent<RoleId>).detail); window.addEventListener('studio:role', on); return () => window.removeEventListener('studio:role', on) }, [])
  useEffect(() => { sessionStorage.setItem(`draft:${projectId}`, draft) }, [draft, projectId])
  useLayoutEffect(() => { if (pinned.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight }, [sessions])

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
    if (clear) { useWork.setState({ draft: '', attachments: [] }); setUseTime(false); recall.current = -1 }
    await useWork.getState().loadHistory()
  }
  const send = () => { if (draft.trim() && !busy && !sending) void submit(request(draft.trim()), true) }
  const resend = (s: AgentSession, text?: string) => {
    const user = s.events.find((e) => e.t === 'user') as Extract<AgentEvent, { t: 'user' }> | undefined
    const same = editors.find((e) => e.id === s.editorId)
    void submit(request(text ?? s.prompt, {
      ...(same ? { agent: same.provider, editorId: same.id, model: s.model, effort: s.effort } : {}), role: s.role, resume: !!text,
      time: user?.time ?? null, range: user?.range ?? null, attachments: user?.attachments ?? []
    }), false)
  }
  const prompts = (sessions ?? []).map((s) => s.prompt).reverse()

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-panel" data-testid="agent-panel">
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-line p-2">
        <div className="flex items-center gap-1.5">
          <EditorPicker value={editorId} onChange={pickEditor} disabled={!!running} />
          {editor && !editor.signedIn && editor.managed && <Button size="sm" variant="primary" onClick={() => setSigning(editor)}>Sign in</Button>}
        </div>
        {editor && !editor.signedIn && !editor.managed && <p className="text-2xs text-warn">This editor uses this computer’s sign-in, which is not ready. Run “{editor.provider === 'claude' ? 'claude auth login' : 'codex login'}” in a terminal, or add an editor with its own sign-in.</p>}
        {agent !== 'manual' && (
          <div className="grid grid-cols-2 gap-1.5 *:last:col-span-2 @sm:grid-cols-[minmax(0,1.2fr)_6.5rem_minmax(0,1.2fr)] @sm:*:last:col-span-1">
            <Select label="Model" value={model} options={(info?.models ?? []).map((m) => ({ value: m.id, label: m.label }))} onChange={(v) => saveEditor({ model: v })} />
            <Select label="Reasoning effort" value={efforts.includes(effort) ? effort : ''} options={efforts.map((v) => ({ value: v, label: v }))} onChange={(v) => saveEditor({ effort: v })} />
            <Select label="Role" value={role} options={(Object.keys(ROLES) as RoleId[]).map((value) => ({ value, label: ROLES[value].label }))} onChange={(v) => { setRole(v); localStorage.setItem('role', v) }} />
          </div>
        )}
        {summary && agent !== 'manual' && (
          <div className={cx('tnum flex items-center gap-2 text-2xs', peak !== null && peak >= NEAR_LIMIT ? 'text-warn' : 'text-fg-3')} data-testid="editor-limits">
            <span className="truncate">Limits used: {summary}{peak !== null && peak >= 1 ? ' · limit reached' : ''}</span>
            <span className="ml-auto hidden shrink-0 text-fg-4 @md:inline">{editor?.usage.checkedAt ? `read ${ago(editor.usage.checkedAt)}` : ''}</span>
          </div>
        )}
        {roomier && (
          <div className="flex items-center gap-2 rounded-sm border border-warn/40 bg-warn/10 px-2 py-1 text-2xs" role="status">
            <span className="min-w-0 flex-1">{editor!.name} is nearly out. {roomier.name} has {usageSummary(roomier.usage, now) ? `more room (${usageSummary(roomier.usage, now)})` : 'room'}.</span>
            <Button size="sm" onClick={() => pickEditor(roomier.id)}>Use {roomier.name}</Button>
          </div>
        )}
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-auto" aria-live="polite"
        onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
        {sessions === null ? <div className="space-y-2 p-3"><div className="skeleton h-14 rounded-md" /><div className="skeleton h-7 rounded-sm" /></div>
          : !sessions.length ? (
            <div className="flex flex-col gap-4 p-3" data-testid="start-edit">
              <section aria-labelledby="who-edits">
                <h2 id="who-edits" className="label mb-1.5">Who edits</h2>
                <div role="radiogroup" aria-labelledby="who-edits" className="flex flex-col gap-1">
                  {editors.map((e) => (
                    <button key={e.id} type="button" role="radio" aria-checked={e.id === editorId} onClick={() => pickEditor(e.id)} data-editor-choice={e.name}
                      className={cx('flex items-center gap-2.5 rounded-sm border px-2.5 py-1.5 text-left transition-colors duration-100', e.id === editorId ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong hover:bg-hover')}>
                      <Monogram editor={e} />
                      <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-xs">{e.name}</span>
                        <span className={cx('block truncate text-2xs', e.signedIn ? 'text-fg-3' : 'text-warn')}>{editorStatus(e)}</span></span>
                      <UsageBadge editor={e} />
                    </button>
                  ))}
                  <button type="button" onClick={() => useApp.getState().go('editors')} className="flex h-8 items-center gap-2 rounded-sm px-2.5 text-xs text-fg-3 hover:bg-hover hover:text-fg">
                    <Pencil size={13} />Add another Claude or ChatGPT account
                  </button>
                </div>
              </section>
              <section aria-labelledby="first-steps">
                <h2 id="first-steps" className="label mb-1.5">Start with</h2>
                <div className="flex flex-col gap-1">
                  {STARTERS.map((s) => <button key={s.label} type="button" onClick={() => { setRole(s.role); useWork.setState({ draft: s.text }); input.current?.focus() }} className="rounded-sm border border-line px-3 py-1.5 text-left text-fg-2 hover:border-line-strong hover:bg-hover">{s.label}</button>)}
                </div>
              </section>
            </div>
          ) : sessions.map((s, i) => <Session key={s.id} session={s} latest={i === sessions.length - 1} onResend={resend} />)}
      </div>

      <div className="shrink-0 border-t border-line p-2">
        <div className="rounded-md border border-line-strong bg-chrome focus-within:border-accent">
          {(attachments.length > 0 || range || useTime) && (
            <div className="flex flex-wrap gap-1 px-2 pt-2" data-testid="context-chips">
              {range ? <Chip icon={Clock} label={`${timecode(range[0])}–${timecode(range[1])}`} onRemove={() => useWork.setState({ range: null })} />
                : useTime && <Chip icon={Clock} label={`At ${timecode(time)}`} onRemove={() => setUseTime(false)} />}
              {attachments.map((a) => <Chip key={a.relPath} icon={Paperclip} label={a.relPath.split('/').pop()!} image={a.url} onRemove={() => useWork.setState({ attachments: attachments.filter((x) => x !== a) })} />)}
            </div>
          )}
          <Textarea ref={input} aria-label="Instruction for the agent" rows={3} value={draft} placeholder="Make the introduction more engaging"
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
            className="resize-none !border-0 !bg-transparent" />
          <div className="flex items-center gap-1 px-1.5 pb-1.5">
            <IconButton label={useTime ? 'Remove timestamp' : 'Reference the current timestamp'} icon={Clock} active={useTime || !!range} disabled={!!range} onClick={() => setUseTime(!useTime)} />
            <IconButton label="Attach project files" icon={Paperclip} onClick={async () => {
              const files = await api('dialog.files', { title: 'Choose files to import and attach' })
              if (!files.length) return
              await attempt(() => api('assets.import', { projectId, paths: files }), 'Import failed')
              window.dispatchEvent(new CustomEvent('studio:assets'))
              const all = await api('assets.list', { projectId })
              for (const a of all.filter((x) => files.includes(x.sourcePath))) useWork.getState().attach({ relPath: a.relPath, url: a.thumbUrl })
            }} />
            <Presets draft={draft} />
            {agent !== 'manual' && <label className="ml-1 flex items-center gap-1.5 text-2xs text-fg-3"><input type="checkbox" className="accent-(--accent)" checked={resume} onChange={(e) => setResume(e.target.checked)} />Continue<span className="hidden @md:inline">&nbsp;conversation</span></label>}
            <span className="flex-1" />
            {running ? <Button icon={Square} onClick={() => void attempt(() => api('agent.stop', { projectId }))}>Stop</Button>
              : <Button variant="primary" icon={agent === 'manual' ? Copy : ArrowUp} busy={sending} disabled={!draft.trim() || !!busy || (agent !== 'manual' && (info?.available === false || !editor?.signedIn))} onClick={send} title="Ctrl+Enter">{agent === 'manual' ? 'Prepare handoff' : 'Send'}</Button>}
          </div>
        </div>
        <p className="mt-1 truncate text-2xs text-fg-4" title={agent === 'claude' || agent === 'codex' ? `${editor?.name ?? 'The editor'} sends your instruction and the files it reads to ${agent === 'claude' ? 'Anthropic' : 'OpenAI'}.` : undefined}>{busy === 'render' ? 'Editing is paused while this project renders.' : agent === 'manual' ? 'Nothing is sent. You paste the prompt where you choose.' : `Sent to ${agent === 'claude' ? 'Anthropic' : 'OpenAI'} with the files it reads · Ctrl+Enter to send`}</p>
      </div>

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
          <li>Do not continue if a client agreement forbids AI processing of this material.</li>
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
