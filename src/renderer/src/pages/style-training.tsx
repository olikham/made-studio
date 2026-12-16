/** The steps of training a style: its progress, the questions it asks, the changes to keep, and its history. */
import { useEffect, useState } from 'react'
import { ArrowLeft, Square } from 'lucide-react'
import { guideChanges, guideOf, mergeGuide, partLabel, type Style, type StyleProposal, type StyleVersion, type TrainingProgress } from '@shared/style'
import { ActionEditor, useActionEditor, useEditorName } from '../editors'
import { ago, api, attempt, cx } from '../lib'
import { Button, Dialog, Input, Progress, Spinner } from '../ui'

/** A part's text, with its "- " lines as a list. */
export function GuideText({ text, className }: { text: string; className?: string }) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const bullet = /^[-•*]\s+/
  return (
    <span className={cx('flex flex-col gap-1 leading-relaxed', className)}>
      {lines.map((l, i) => bullet.test(l)
        ? <span key={i} className="relative pl-3.5"><span aria-hidden className="absolute top-[0.65em] left-0.5 size-1 rounded-full bg-fg-4" />{l.replace(bullet, '')}</span>
        : <span key={i}>{l}</span>)}
    </span>
  )
}

export function TrainingPanel({ progress, onStop }: { progress: TrainingProgress; onStop: () => Promise<unknown> }) {
  const [stopping, setStopping] = useState(false)
  const { phase, done, total, detail } = progress, name = useEditorName(progress.editorId)
  const title = phase === 'measuring' ? 'Measuring the references' : phase === 'studying' ? `${name} is studying the references` : `${name} is adding your answers`
  const now = phase === 'measuring' ? `${Math.min(done + 1, total)} of ${total}${detail ? ` · ${detail}` : ''}`
    : phase === 'studying' && done < total ? `${done} of ${total} pictures looked at` : 'Writing the guide'
  return (
    <div data-testid="style-progress" className="flex items-center gap-4 rounded-lg border border-line bg-raised/45 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p role="status" className="font-medium">{title}</p>
        <p className="tnum mt-0.5 mb-2.5 truncate text-xs text-fg-3">{now}</p>
        {total > 0 && <Progress value={(done / total) * 100} label={title} />}
        <p className="mt-2 text-2xs text-fg-3">You can leave this page. Training carries on.</p>
      </div>
      <Button icon={Square} busy={stopping} onClick={() => { setStopping(true); void onStop().finally(() => setStopping(false)) }}>Stop</Button>
    </div>
  )
}

/** The questions training asks, one at a time. Nothing is sent until the last one is answered or skipped. */
export function QuestionsPanel({ style, proposal }: { style: Style; proposal: StyleProposal }) {
  const { questions } = proposal
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(questions.map((q) => [q.id, q.answer ?? ''])))
  const [at, setAt] = useState(0)
  const [own, setOwn] = useState('')
  const [busy, setBusy] = useState(false)
  const q = questions[at], choice = useActionEditor('style')
  /** The last answer sends them all, which needs an editor. */
  const last = at + 1 === questions.length
  // Going back to a question answered in the user's own words shows those words again.
  useEffect(() => { setOwn(q.options.includes(answers[q.id]) ? '' : answers[q.id]) }, [q.id])

  const send = async (final: Record<string, string>) => {
    const editorId = await choice.start()
    if (!editorId) return
    setBusy(true)
    await attempt(() => api('styles.answer', { id: style.id, values: final, editorId }), 'Your answers were not sent')
    setBusy(false)
  }
  const next = (answer: string) => {
    const all = { ...answers, [q.id]: answer.trim() }
    setAnswers(all)
    if (at + 1 < questions.length) setAt(at + 1)
    else void send(all)
  }

  return (
    <section data-testid="style-questions" aria-label="Questions about this style" className="rounded-lg border border-accent/40 bg-raised/45 p-5">
      <div className="flex h-6 items-center justify-between text-xs text-fg-3">
        <span className="flex items-center gap-3">
          {at > 0 && <button type="button" onClick={() => setAt(at - 1)} className="flex items-center gap-1 hover:text-fg"><ArrowLeft size={13} />Back</button>}
          <span className="tnum">Question {at + 1} of {questions.length}</span>
        </span>
        <span className="flex items-center gap-3"><ActionEditor choice={choice} label="Finish with" disabled={busy} /><button type="button" disabled={busy || !choice.ready} onClick={() => void send(answers)} className="hover:text-fg disabled:opacity-45">Skip the rest</button></span>
      </div>
      <p className="mt-2 text-lg font-medium tracking-[-0.01em]" aria-live="polite">{q.question}</p>
      {q.options.length > 0 && <div className="mt-4 flex flex-wrap gap-2">
        {q.options.map((o) => (
          <button key={o} type="button" disabled={busy || (last && !choice.ready)} aria-pressed={answers[q.id] === o} onClick={() => next(o)}
            className={cx('min-h-8 rounded-[9px] border bg-raised/55 px-3.5 py-1.5 text-left transition-[background-color,border-color,transform] duration-150 hover:bg-raised/90 active:scale-[0.98] disabled:opacity-45',
              answers[q.id] === o ? 'border-accent' : 'border-line-strong hover:border-fg-4')}>{o}</button>
        ))}
      </div>}
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (own.trim()) next(own) }}>
        <Input aria-label="Type your own answer" className="!h-8" maxLength={1000} placeholder={q.options.length ? 'Or type your own answer' : 'Type your answer'} value={own} onChange={(e) => setOwn(e.target.value)} />
        <Button type="submit" size="lg" variant={own.trim() ? 'primary' : 'secondary'} disabled={!own.trim() || (last && !choice.ready)} busy={busy}>Answer</Button>
        <Button size="lg" variant="ghost" disabled={busy || (last && !choice.ready)} onClick={() => next('')}>Skip</Button>
      </form>
    </section>
  )
}

/** What a retraining wants to change, before and after, waiting for a yes. */
export function ChangesPanel({ style, proposal, onDone }: { style: Style; proposal: StyleProposal; onDone: (s: Style) => void }) {
  const [busy, setBusy] = useState(false)
  const changes = guideChanges(guideOf(style), mergeGuide(guideOf(style), proposal.guide, style.locked))
  const decide = async (on: boolean) => {
    setBusy(true)
    const next = await attempt(() => api('styles.decide', { id: style.id, on }), 'That did not work')
    setBusy(false)
    if (next) onDone(next)
  }
  return (
    <section data-testid="style-changes" aria-label="Suggested changes" className="overflow-hidden rounded-lg border border-accent/40 bg-raised/45">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div>
          <p className="font-medium">{changes.length ? `Training suggests ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}` : 'Your own edits already cover these changes'}</p>
          <p className="mt-0.5 text-xs text-fg-3">Your style stays as it is until you keep them.</p>
        </div>
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => void decide(false)}>Discard</Button>
          <Button variant="primary" busy={busy} onClick={() => void decide(true)}>{changes.length ? 'Keep changes' : 'Done'}</Button>
        </div>
      </header>
      {changes.map((c) => (
        <div key={c.part} className="border-b border-line px-5 py-4 last:border-0">
          <p className="font-medium">{partLabel(c.part)}{proposal.why[c.part] && <span className="font-normal text-fg-3"> · {proposal.why[c.part]}</span>}</p>
          <div className="mt-2.5 grid gap-5 lg:grid-cols-2">
            <div><p className="mb-1 text-2xs text-fg-3">Now</p>{c.before ? <GuideText text={c.before} className="text-fg-3" /> : <span className="text-fg-3">Nothing yet</span>}</div>
            <div><p className="mb-1 text-2xs text-accent">New</p><GuideText text={c.after} /></div>
          </div>
        </div>
      ))}
    </section>
  )
}

export function HistoryDialog({ style, onClose, onRestored }: { style: Style; onClose: () => void; onRestored: (s: Style) => void }) {
  const [versions, setVersions] = useState<StyleVersion[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => { void attempt(() => api('styles.versions', { id: style.id }), 'Could not load the history').then((v) => setVersions(v ?? [])) }, [style.id, style.updatedAt])
  const back = async (v: StyleVersion) => {
    setBusy(v.id)
    const next = await attempt(() => api('styles.restore', { id: style.id, versionId: v.id }), 'Could not go back')
    setBusy(null)
    if (next) { onRestored(next); onClose() }
  }
  return (
    <Dialog open onClose={onClose} title="History" description="Every training and edit is kept. Going back never deletes a version.">
      {!versions ? <Spinner label="Loading history" /> : !versions.length ? <p className="text-fg-3">No versions yet. The first one is made when you train or edit the style.</p> : (
        <ul data-testid="style-versions" className="-my-2">
          {versions.map((v, i) => {
            const differs = guideChanges(guideOf(style), v.guide).map((c) => partLabel(c.part))
            return (
              <li key={v.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{v.label}</span>
                  <span className="block truncate text-2xs text-fg-3">{ago(v.at)}{i > 0 && (differs.length ? ` · different: ${differs.join(', ')}` : ' · same guide as now')}</span>
                </span>
                {i === 0 ? <span className="text-2xs text-fg-3">Current</span> : <Button size="sm" busy={busy === v.id} disabled={!!busy} onClick={() => void back(v)}>Go back to this</Button>}
              </li>
            )
          })}
        </ul>
      )}
    </Dialog>
  )
}
