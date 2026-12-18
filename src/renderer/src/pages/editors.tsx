/** One card per Claude or ChatGPT account, with its 5-hour and weekly plan limits as rings. Lives in Settings, under AI. */
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Ellipsis, LogIn, LogOut, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react'
import { PROVIDER_LABEL, type Editor } from '@shared/types'
import { AddEditor, EditorRow, Monogram, SignInDialog } from '../editors'
import { ago, api, attempt, cx, useApp } from '../lib'
import { Button, Dialog, Menu } from '../ui'
import { AURA, Ring, SOURCE, useFreshLimits, useNow } from './editor-usage'

function EditorCard({ editor, now, checking, onCheck, onSignIn, onSettings }: {
  editor: Editor; now: number; checking: boolean; onCheck: () => void; onSignIn: () => void; onSettings: () => void
}) {
  const projects = useApp((s) => s.projects)
  const { usage } = editor
  const plan = usage.plan ?? (editor.signedIn ? editor.detail.replace(/^Claude /, '') : null)
  const account = editor.account ?? usage.account
  const reload = () => void useApp.getState().loadEditors()
  const read = checking ? 'Checking' : usage.checkedAt ? `Read ${ago(usage.checkedAt)} ${usage.source ? SOURCE[usage.source] : ''}`.trim() : ''
  const doing = editor.working.map((id) => projects.find((p) => p.id === id)?.name ?? 'a project').join(', ')
  return (
    <li data-editor-card={editor.name} className="lit-hover relative isolate flex min-h-[236px] flex-col overflow-hidden rounded-2xl glass p-5">
      {/* Each provider has its own colour of light, rising from the top of the card. */}
      <div aria-hidden className="absolute inset-0 -z-10" style={{ background: `radial-gradient(90% 55% at 50% -5%, color-mix(in oklab, ${AURA[editor.provider] ?? 'var(--accent)'} ${editor.signedIn ? 22 : 8}%, transparent), transparent 75%)` }} />
      <div className="flex items-start gap-3">
        <span title={doing && `Editing ${doing}`} className={cx('rounded-full', doing && 'lit')} style={{ filter: `drop-shadow(0 0 10px color-mix(in oklab, ${AURA[editor.provider] ?? 'var(--accent)'} 50%, transparent))` }}><Monogram editor={editor} size={40} /></span>
        <div className="min-w-0 flex-1 leading-tight">
          <p data-own className="truncate pb-1 font-display text-[26px] leading-none" title={account ?? undefined}>{editor.name}</p>
          <p className="truncate text-2xs text-fg-3">{[PROVIDER_LABEL[editor.provider], plan].filter(Boolean).join(' · ')}</p>
        </div>
        <Menu trigger={<button type="button" aria-label={`${editor.name} options`} className="-mt-1 -mr-1.5 inline-flex size-6.5 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>} items={[
          { label: editor.provider === 'claude' ? 'Check limits (uses a little allowance)' : 'Check limits', icon: RefreshCw, onSelect: onCheck, disabled: !editor.signedIn || checking },
          { label: 'Account settings', icon: Settings2, onSelect: onSettings },
          ...(editor.managed ? [editor.signedIn
            ? { label: 'Sign out', icon: LogOut, onSelect: () => void attempt(() => api('editors.signOut', { id: editor.id }), 'Not signed out').then(reload) }
            : { label: 'Sign in', icon: LogIn, onSelect: onSignIn }] : []),
          'separator',
          { label: 'Remove account', icon: Trash2, danger: true, onSelect: () => {
            const text = editor.managed ? `Remove ${editor.name}? It is signed out and its sign-in folder is deleted. Past conversations stay in your projects.` : `Remove ${editor.name}? This computer’s own sign-in is not changed.`
            if (confirm(text)) void attempt(() => api('editors.remove', { id: editor.id }), 'Not removed').then(reload)
          } }
        ]} />
      </div>

      <div className="flex flex-1 flex-col justify-center gap-4 pt-4">
        {editor.signedIn ? (
          <div className="grid grid-cols-2 gap-3">
            <Ring label="5-hour" window={usage.fiveHour} now={now} editor={editor.name} read={read} />
            <Ring label="Weekly" window={usage.week} now={now} editor={editor.name} read={read} />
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
    </li>
  )
}

export function Accounts() {
  const editors = useApp((s) => s.editors), now = useNow()
  const [adding, setAdding] = useState(false)
  const [signing, setSigning] = useState<Editor | null>(null)
  const [settingsFor, setSettingsFor] = useState<string | null>(null)
  const [checking, setChecking] = useState<string | null>(null)
  useFreshLimits()
  useEffect(() => { void useApp.getState().loadEditors() }, [])

  const check = async (editor: Editor) => {
    setChecking(editor.id)
    const read = await attempt(() => api('editors.checkUsage', { id: editor.id }).then(() => true), `Could not read ${editor.name}’s limits`)
    setChecking(null)
    if (read) toast.success(`${editor.name}’s limits are up to date`)
  }
  const editing = editors?.find((e) => e.id === settingsFor) ?? null
  return (
    <>
      <ul data-testid="accounts" className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-5">
        {editors === null ? [0, 1].map((i) => <li key={i} className="skeleton min-h-[236px] rounded-2xl" />)
          : editors.map((e) => <EditorCard key={e.id} editor={e} now={now} checking={checking === e.id} onCheck={() => void check(e)} onSignIn={() => setSigning(e)} onSettings={() => setSettingsFor(e.id)} />)}
        <li className="min-h-[236px]">
          <button type="button" onClick={() => setAdding(true)}
            className="group flex size-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line-strong text-fg-3 transition-colors duration-150 hover:border-accent/50 hover:bg-accent-soft hover:text-fg">
            <span className="flex size-14 items-center justify-center rounded-full border border-line-strong transition-[box-shadow,border-color,color] duration-200 group-hover:border-accent group-hover:text-accent group-hover:shadow-[0_0_24px_-4px_var(--accent)]"><Plus size={22} /></span>
            Add account
          </button>
        </li>
      </ul>
      <AddEditor open={adding} onClose={() => setAdding(false)} onCreated={(e) => { if (e.managed) setSigning(e) }} />
      <SignInDialog editor={signing} onClose={() => setSigning(null)} />
      <Dialog open={!!editing} onClose={() => setSettingsFor(null)} width={640} title={editing ? `${editing.name} settings` : 'Account settings'}>
        {editing && <ul className="-mt-3 [&>li]:border-b-0"><EditorRow editor={editing} onSignIn={(e) => { setSettingsFor(null); setSigning(e) }} /></ul>}
      </Dialog>
    </>
  )
}
