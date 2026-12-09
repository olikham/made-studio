/** Editors page: one square per Claude or ChatGPT account, with its 5-hour and weekly plan limits. */
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Ellipsis, LogIn, LogOut, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react'
import { PROVIDER_LABEL, type Editor } from '@shared/types'
import { AddEditor, EditorRow, Monogram, SignInDialog } from '../editors'
import { ago, api, attempt, cx, useApp } from '../lib'
import { Button, Dialog, Menu, Page, Tip } from '../ui'
import { AURA, Ring, SOURCE, useNow } from './editor-usage'

function EditorCard({ editor, now, checking, onCheck, onSignIn, onSettings }: {
  editor: Editor; now: number; checking: boolean; onCheck: () => void; onSignIn: () => void; onSettings: () => void
}) {
  const projects = useApp((s) => s.projects)
  const { usage } = editor
  const plan = usage.plan ?? (editor.signedIn ? editor.detail.replace(/^Claude /, '') : null)
  const account = editor.account ?? usage.account
  const reload = () => void useApp.getState().loadEditors()
  const checkHint = editor.provider === 'claude'
    ? 'Sends Claude one tiny Haiku prompt, which uses a sliver of the 5-hour allowance'
    : 'Asks ChatGPT for the current figures. Uses no allowance.'
  return (
    <li data-editor-card={editor.name} className="lit-hover relative isolate flex min-h-[340px] flex-col overflow-hidden rounded-2xl glass p-5">
      {/* Each provider has its own colour of light, rising from the top of the card. */}
      <div aria-hidden className="absolute inset-0 -z-10" style={{ background: `radial-gradient(90% 55% at 50% -5%, color-mix(in oklab, ${AURA[editor.provider] ?? 'var(--accent)'} ${editor.signedIn ? 22 : 8}%, transparent), transparent 75%)` }} />
      <div className="flex items-start gap-3">
        <span className={cx('rounded-full', editor.working.length > 0 && 'lit')} style={{ filter: `drop-shadow(0 0 10px color-mix(in oklab, ${AURA[editor.provider] ?? 'var(--accent)'} 50%, transparent))` }}><Monogram editor={editor} size={40} /></span>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-display text-[26px] leading-none">{editor.name}</p>
          <p className="truncate text-2xs text-fg-3">{[PROVIDER_LABEL[editor.provider], plan].filter(Boolean).join(' · ')}</p>
          {account && <p className="selectable truncate text-2xs text-fg-3" title={account}>{account}</p>}
        </div>
        <Menu trigger={<button type="button" aria-label={`${editor.name} options`} className="-mt-1 -mr-1.5 inline-flex size-6.5 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>} items={[
          { label: 'Check limits now', icon: RefreshCw, onSelect: onCheck, disabled: !editor.signedIn || checking },
          { label: 'Editor settings', icon: Settings2, onSelect: onSettings },
          ...(editor.managed ? [editor.signedIn
            ? { label: 'Sign out', icon: LogOut, onSelect: () => void attempt(() => api('editors.signOut', { id: editor.id }), 'Not signed out').then(reload) }
            : { label: 'Sign in', icon: LogIn, onSelect: onSignIn }] : []),
          'separator',
          { label: 'Remove editor', icon: Trash2, danger: true, onSelect: () => {
            const text = editor.managed ? `Remove ${editor.name}? It is signed out and its sign-in folder is deleted. Past conversations stay in your projects.` : `Remove ${editor.name}? This computer’s own sign-in is not changed.`
            if (confirm(text)) void attempt(() => api('editors.remove', { id: editor.id }), 'Not removed').then(reload)
          } }
        ]} />
      </div>

      <div className="flex flex-1 flex-col justify-center gap-4 py-4">
        {editor.signedIn ? (
          <div className="grid grid-cols-2 gap-3">
            <Ring label="5-hour" window={usage.fiveHour} now={now} editor={editor.name} />
            <Ring label="Weekly" window={usage.week} now={now} editor={editor.name} />
          </div>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <p className="text-xs text-warn">{editor.detail}</p>
            {editor.managed
              ? <Button size="sm" variant="primary" icon={LogIn} onClick={onSignIn}>Sign in</Button>
              : <p className="text-2xs text-fg-3">Uses this computer’s sign-in. Run {editor.provider === 'claude' ? '“claude auth login”' : '“codex login”'} in a terminal.</p>}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-line pt-2.5 text-2xs text-fg-3">
        <span className="min-w-0 flex-1 truncate" aria-live="polite">
          {editor.working.length > 0
            ? <span className="text-fg-2">Editing {editor.working.map((id) => projects.find((p) => p.id === id)?.name ?? 'a project').join(', ')}</span>
            : checking ? 'Checking…'
            : usage.checkedAt ? `Read ${ago(usage.checkedAt)} ${usage.source ? SOURCE[usage.source] : ''}`
            : editor.signedIn ? (editor.provider === 'claude' ? 'Updates after its next edit' : 'Not read yet') : ''}
        </span>
        {editor.signedIn && (
          <Tip label={checkHint}>
            <Button size="sm" variant="ghost" icon={RefreshCw} busy={checking} disabled={checking || editor.working.length > 0} onClick={onCheck}
              aria-label={`Check ${editor.name} limits`}>Check</Button>
          </Tip>
        )}
      </div>
    </li>
  )
}

export function EditorsPage() {
  const editors = useApp((s) => s.editors)
  const now = useNow()
  const [adding, setAdding] = useState(false)
  const [signing, setSigning] = useState<Editor | null>(null)
  const [settingsFor, setSettingsFor] = useState<string | null>(null)
  const [checking, setChecking] = useState<string[]>([])
  const auto = useRef(new Set<string>())

  const check = async (editor: Editor, quiet = false) => {
    setChecking((c) => [...c, editor.id])
    try {
      await api('editors.checkUsage', { id: editor.id })
      if (!quiet) toast.success(`${editor.name}’s limits are up to date`)
    } catch (error) {
      if (!quiet) toast.error(`Could not read ${editor.name}’s limits`, { description: (error as Error).message, duration: 9000 })
    } finally {
      setChecking((c) => c.filter((id) => id !== editor.id))
    }
  }

  useEffect(() => { void useApp.getState().loadEditors() }, [])

  // ChatGPT limits cost nothing to read, so keep them fresh while the page is open.
  useEffect(() => {
    const refresh = () => {
      for (const e of useApp.getState().editors ?? []) {
        if (e.provider !== 'codex' || !e.signedIn) continue
        const age = e.usage.checkedAt ? Date.now() - new Date(e.usage.checkedAt).getTime() : Infinity
        if (age > 2 * 60_000 && !auto.current.has(e.id)) {
          auto.current.add(e.id)
          void check(e, true).finally(() => auto.current.delete(e.id))
        }
      }
    }
    refresh()
    const t = setInterval(refresh, 5 * 60_000)
    return () => clearInterval(t)
  }, [editors === null])

  const editing = editors?.find((e) => e.id === settingsFor) ?? null
  return (
    <Page title="Editors" bare>
      <div className="px-8 pt-1 pb-10" data-testid="editors-page">
        <p className="mb-6 max-w-2xl text-[13px] leading-relaxed text-fg-3">
          Each editor is one Claude or ChatGPT account. ChatGPT limits refresh on their own; Claude limits update after each edit, or when you press Check.
        </p>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-5">
          {editors === null
            ? Array.from({ length: 3 }, (_, i) => <li key={i} className="skeleton min-h-[340px] rounded-2xl" />)
            : editors.map((e) => (
                <EditorCard key={e.id} editor={e} now={now} checking={checking.includes(e.id)} onCheck={() => void check(e)}
                  onSignIn={() => setSigning(e)} onSettings={() => setSettingsFor(e.id)} />
              ))}
          <li className="min-h-[340px]">
            <button type="button" onClick={() => setAdding(true)} data-testid="add-editor-tile"
              className="group flex size-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-line-strong text-fg-3 transition-colors duration-150 hover:border-[color-mix(in_oklab,var(--accent)_45%,transparent)] hover:bg-accent-soft hover:text-fg active:scale-[0.99]">
              <span className="flex size-14 items-center justify-center rounded-full border border-line-strong transition-[box-shadow,border-color] duration-200 group-hover:border-accent group-hover:text-accent group-hover:shadow-[0_0_24px_-4px_var(--accent)]"><Plus size={22} strokeWidth={1.75} /></span>
              <span className="font-display text-[24px] text-fg">Add editor</span>
              <span className="text-2xs text-fg-4 group-hover:text-fg-3">A Claude or ChatGPT account</span>
            </button>
          </li>
        </ul>
      </div>
      <AddEditor open={adding} onClose={() => setAdding(false)} onCreated={(e) => { if (e.managed) setSigning(e) }} />
      <SignInDialog editor={signing} onClose={() => setSigning(null)} />
      <Dialog open={!!editing} onClose={() => setSettingsFor(null)} width={640} title={editing ? `${editing.name} settings` : 'Editor settings'}
        description="Name, model, reasoning effort and the role it takes by default.">
        {editing && <ul className="-mt-3 [&>li]:border-b-0"><EditorRow editor={editing} onSignIn={(e) => { setSettingsFor(null); setSigning(e) }} /></ul>}
      </Dialog>
    </Page>
  )
}
