/** Editors: one per signed-in Claude or ChatGPT account. Pick one per edit, manage them in Settings. */
import { actionEditorId, EDITOR_ACTIONS, preferredEditorId, type EditorAction } from '@shared/routing'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Menu as BaseMenu } from '@base-ui/react/menu'
import { toast } from 'sonner'
import { Check, ChevronDown, ExternalLink, Gauge, LogIn, LogOut, Plus, Settings2, Trash2, UserRound, type LucideIcon } from 'lucide-react'
import { PROVIDER_LABEL, ROLES, type Editor, type BrowserChoice, type Provider, type RoleId, type SignInState } from '@shared/types'
import { NEAR_LIMIT, peakUse, usageSummary } from '@shared/limits'
import { api, attempt, cx, useApp } from './lib'
import { Button, Dialog, Field, IconButton, Input, Segmented, Select, Spinner } from './ui'

export const MANUAL = 'manual'

/** Two-letter monogram; the provider is shown as text, not colour. */
export function Monogram({ editor, size = 20 }: { editor: Pick<Editor, 'name' | 'provider'>; size?: number }) {
  const letters = editor.name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?'
  return (
    <span aria-hidden style={{ width: size, height: size, fontSize: size <= 20 ? 9.5 : 11 }}
      className={cx('inline-flex shrink-0 items-center justify-center rounded-full border font-semibold tracking-[0.02em]',
        editor.provider === 'claude' ? 'border-line-strong bg-raised text-fg-2' : 'border-fg-4 bg-chrome text-fg-2')}>
      {letters}
    </span>
  )
}

export const editorStatus = (e: Editor) => (e.signedIn ? [e.detail, e.account].filter(Boolean).join(' · ') : e.detail)

/** The fuller of an editor's two limit windows as a small percentage, toned amber near the limit. */
export function UsageBadge({ editor }: { editor: Editor }) {
  const now = Date.now()
  const peak = editor.signedIn ? peakUse(editor.usage, now) : null
  if (peak === null) return null
  const summary = usageSummary(editor.usage, now)
  return (
    <span title={`Plan limits used: ${summary}`} aria-label={`Plan limits used: ${summary}`}
      className={cx('tnum shrink-0 rounded-sm px-1 font-mono text-2xs', peak >= 1 ? 'bg-bad/15 text-bad' : peak >= NEAR_LIMIT ? 'bg-warn/15 text-warn' : 'text-fg-3')}>
      {Math.round(peak * 100)}%
    </span>
  )
}

export function modelsFor(provider: Provider) {
  return useApp.getState().agents.find((a) => a.id === provider)?.models ?? []
}

/** The editor a project should use: see preferredEditorId. */
export const preferredEditor = (editors: Editor[], saved: string | null, fallback: string): string => preferredEditorId(editors, saved, fallback, MANUAL)

/** The editor chooser at the top of the agent panel. */
export function EditorPicker({ value, onChange, disabled, compact, action }: { value: string; onChange: (id: string) => void; disabled?: boolean; compact?: boolean; /** What it is chosen for, outside a project. There is then no manual handoff. */ action?: string }) {
  const editors = useApp((s) => s.editors) ?? []
  const current = editors.find((e) => e.id === value)
  const row = 'flex min-h-9 w-full cursor-default items-center gap-2.5 rounded-sm px-2 py-1 outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-40'
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger disabled={disabled} aria-label={action ? `Editor for ${action}: ${current?.name ?? 'none chosen'}` : 'Editor'} data-testid={action ? 'action-editor' : 'editor-picker'} title={compact && current ? editorStatus(current) : undefined}
        className={cx('flex min-w-0 items-center gap-2.5 text-left transition-colors duration-100 disabled:opacity-45',
          action ? 'h-7 max-w-52 rounded-[8px] border border-line px-1.5 hover:border-line-strong hover:bg-hover' : compact ? 'mr-auto h-7 rounded-[8px] px-1.5 hover:bg-hover' : 'h-10 flex-1 rounded-[11px] border border-[var(--glass-edge)] bg-field px-2.5 shadow-[inset_0_1px_0_var(--glass-top)] hover:border-line-strong')}>
        {current ? <Monogram editor={current} size={compact ? 18 : 20} /> : <UserRound size={15} className="text-fg-3" />}
        <span className="min-w-0 flex-1 leading-tight">
          <span data-testid="editor-name" className="block min-w-[6ch] truncate text-xs font-medium">{current ? current.name : action ? 'Choose an editor' : 'Manual handoff'}</span>
          {(!compact || (current && !current.signedIn)) && <span className={cx('block truncate text-2xs', current && !current.signedIn ? 'text-warn' : 'text-fg-3')}>
            {current ? (current.signedIn ? editorStatus(current) : action ? 'Not signed in' : `${PROVIDER_LABEL[current.provider]} · ${editorStatus(current)}`) : 'Copy a prepared prompt into any tool'}
          </span>}
        </span>
        {current && <UsageBadge editor={current} />}
        <ChevronDown size={13} className="shrink-0 text-fg-3" />
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner sideOffset={4} align="start" className="z-60">
          <BaseMenu.Popup className="pop max-h-96 w-(--anchor-width) min-w-64 overflow-auto rounded-md bg-raised p-1 shadow-(--shadow) outline-none">
            {(['claude', 'codex'] as const).map((provider) => {
              const group = editors.filter((e) => e.provider === provider)
              if (!group.length) return null
              return (
                <BaseMenu.Group key={provider}>
                  <BaseMenu.GroupLabel className="label px-2 pt-1.5 pb-1">{PROVIDER_LABEL[provider]}</BaseMenu.GroupLabel>
                  {group.map((e) => (
                    <BaseMenu.Item key={e.id} onClick={() => onChange(e.id)} className={row} data-editor={e.name}>
                      <Monogram editor={e} />
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate text-xs">{e.name}</span>
                        <span className={cx('block truncate text-2xs', e.signedIn ? 'text-fg-3' : 'text-warn')}>
                          {editorStatus(e)}{e.working.length ? ` · editing ${e.working.length} ${e.working.length === 1 ? 'project' : 'projects'}` : ''}
                        </span>
                      </span>
                      <UsageBadge editor={e} />
                      {e.id === value && <Check size={13} className="text-accent" />}
                    </BaseMenu.Item>
                  ))}
                </BaseMenu.Group>
              )
            })}
            <div className="mx-1 my-1 h-px bg-line" />
            {!action && <BaseMenu.Item onClick={() => onChange(MANUAL)} className={row}>
              <UserRound size={15} className="text-fg-3" /><span className="flex-1 text-xs">Manual handoff</span>{value === MANUAL && <Check size={13} className="text-accent" />}
            </BaseMenu.Item>}
            <BaseMenu.Item onClick={() => useApp.setState({ editorsDialog: true })} className={row}>
              <Settings2 size={15} className="text-fg-3" /><span className="flex-1 text-xs">Add or manage editors</span>
            </BaseMenu.Item>
            <BaseMenu.Item onClick={() => useApp.getState().go('editors')} className={row}>
              <Gauge size={15} className="text-fg-3" /><span className="flex-1 text-xs">See usage limits</span>
            </BaseMenu.Item>
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  )
}

const COMPANY: Record<Provider, string> = { claude: 'Anthropic', codex: 'OpenAI' }

/** Asks once for each company before anything is sent to it. `dialog` has to be shown by whoever asks. */
export function useConsent(): { allow: (provider: Provider) => Promise<boolean>; dialog: ReactNode } {
  const [asking, setAsking] = useState<Provider | null>(null), answer = useRef<(yes: boolean) => void>(() => {})
  const allow = async (provider: Provider) => {
    if (useApp.getState().settings!.consent[provider]) return true
    setAsking(provider)
    return new Promise<boolean>((resolve) => { answer.current = resolve })
  }
  const done = (yes: boolean) => { setAsking(null); answer.current(yes) }
  const company = COMPANY[asking ?? 'claude'], plan = asking === 'codex' ? 'ChatGPT' : 'Claude'
  return {
    allow,
    dialog: asking && (
      <Dialog open onClose={() => done(false)} title={`Send content to ${company}?`}
        footer={<><Button variant="ghost" onClick={() => done(false)}>Cancel</Button><Button variant="primary" onClick={async () => {
          const { settings, saveSettings } = useApp.getState()
          await saveSettings({ consent: { ...settings!.consent, [asking]: true } })
          done(useApp.getState().settings!.consent[asking])
        }}>Allow and continue</Button></>}>
        <ul className="list-disc space-y-1.5 pl-4 text-fg-2">
          <li>The pictures, text and records this action needs are sent to {company}. Editing a project also lets the editor read the files in its folder.</li>
          <li>It runs under your own {plan} plan and its data settings.</li>
          <li>Do not continue if an agreement forbids AI processing of this material.</li>
          <li>You can withdraw this in Settings.</li>
        </ul>
      </Dialog>
    )
  }
}

/** What each action is called in its picker. */
const ACTION_NAME: Record<EditorAction, string> = {
  scene: 'making scenes', split: 'splitting videos', learn: 'learning animations', style: 'training this style', hookVariants: 'making the variants', version: 'this version', listing: 'reading listings', reply: 'drafting replies',
  research: 'research', outreach: 'drafting messages', leads: 'finding leads', proposal: 'drafting proposals', caseStudy: 'drafting case studies', hookIdeas: 'suggesting hooks'
}
export interface ActionChoice { action: EditorAction; id: string | null; editor: Editor | null; /** It can be used now. */ ready: boolean; choose: (id: string) => void; /** Call before the action starts: the editor to use, or null when the user changed their mind. */ start: () => Promise<string | null>; dialog: ReactNode }

/** The editor for one action: the last one chosen for it, or a sensible first one. `fallback` is tried before that. */
export function useActionEditor(action: EditorAction, fallback?: string | null): ActionChoice {
  const editors = useApp((s) => s.editors) ?? [], saved = useApp((s) => s.settings?.editorFor[action])
  const id = actionEditorId(editors, saved, EDITOR_ACTIONS[action], fallback), editor = editors.find((e) => e.id === id) ?? null
  const { allow, dialog } = useConsent()
  const choose = async (next: string) => { const { settings, saveSettings } = useApp.getState(); if (settings && settings.editorFor[action] !== next) await saveSettings({ editorFor: { ...settings.editorFor, [action]: next } }) }
  return {
    action, id, editor, ready: !!editor?.signedIn, choose: (next) => void choose(next), dialog,
    start: async () => {
      if (!editor || !(await allow(editor.provider))) return null
      // Kept on first use too, so signing another editor in never moves the action to it.
      await choose(editor.id)
      return editor.id
    }
  }
}

/** The picker beside an action. It also shows the consent question, so each choice is shown by one picker only. */
export function ActionEditor({ choice, label, disabled }: { choice: ActionChoice; label?: string; disabled?: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {label && <span className="shrink-0 text-xs text-fg-3">{label}</span>}
      <EditorPicker compact action={ACTION_NAME[choice.action]} value={choice.id ?? ''} onChange={choice.choose} disabled={disabled} />
      {choice.dialog}
    </span>
  )
}

/** An editor's name, for telling the user who is at work. */
export const useEditorName = (id: string | undefined, otherwise = 'The editor'): string => useApp((s) => s.editors?.find((e) => e.id === id)?.name) ?? otherwise

const STAGE_TEXT: Record<SignInState['stage'], string> = {
  starting: 'Starting the official sign-in', window: '', browser: '', done: 'Signed in', failed: 'Sign-in did not finish', cancelled: 'Sign-in cancelled'
}

/** The choice that keeps a ChatGPT sign-in inside Made Studio instead of a browser. */
const PRIVATE = 'private-window'
const LAST_BROWSER = 'sign-in-browser'

/** Follows one editor's sign-in: Claude in a private window, ChatGPT in the browser you choose. */
export function SignInDialog({ editor, onClose }: { editor: Editor | null; onClose: () => void }) {
  const [state, setState] = useState<SignInState>({ stage: 'starting' })
  const [choosing, setChoosing] = useState(false)
  const [browsers, setBrowsers] = useState<BrowserChoice[] | null>(null)
  const [browser, setBrowser] = useState('')
  const start = (id: string, chosen?: string) => {
    setState({ stage: 'starting' })
    void attempt(() => api('editors.signIn', { id, browser: chosen }), 'Sign-in could not start')
      .then((r) => { if (r === undefined) setState({ stage: 'failed', error: 'Sign-in could not start.' }) })
  }
  useEffect(() => {
    if (!editor) return
    let current = true
    const choose = editor.provider === 'codex'
    setChoosing(choose)
    setState({ stage: 'starting' })
    const off = window.studio.onEvent((e) => {
      if (e.type !== 'signin' || e.editorId !== editor.id) return
      setState(e.state)
      if (e.state.stage === 'done') {
        toast.success(`${editor.name} is signed in`, { description: e.state.account ?? undefined })
        void useApp.getState().loadEditors()
        onClose()
      }
    })
    if (choose) {
      void attempt(() => api('editors.browsers'), 'Browsers could not be listed').then((found = []) => {
        if (!current) return
        const last = localStorage.getItem(LAST_BROWSER)
        setBrowsers(found)
        setBrowser(last && (last === PRIVATE || found.some((b) => b.id === last)) ? last : found[0]?.id ?? PRIVATE)
      })
    } else start(editor.id)
    return () => { current = false; off() }
  }, [editor?.id])
  if (!editor) return null
  const cancel = () => { void api('editors.signInCancel', { id: editor.id }); onClose() }
  const provider = editor.provider === 'claude' ? 'Claude' : 'ChatGPT'
  const openChosen = () => {
    localStorage.setItem(LAST_BROWSER, browser)
    setChoosing(false)
    start(editor.id, browser === PRIVATE ? undefined : browser)
  }
  const chooseAgain = () => { void api('editors.signInCancel', { id: editor.id }); setChoosing(true) }
  if (choosing) return (
    <Dialog open onClose={onClose} title={`Sign in ${editor.name}`} description={`${PROVIDER_LABEL[editor.provider]} · a separate account, kept in its own sign-in folder`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon={ExternalLink} disabled={!browser} onClick={openChosen}>Open sign-in page</Button></>}>
      <form className="min-h-36" onSubmit={(e) => { e.preventDefault(); if (browser) openChosen() }}>
        {!browsers ? <div className="h-36"><Spinner label="Finding your browsers" /></div> : (
          <fieldset className="flex flex-col gap-1.5" data-testid="browser-choice">
            <legend className="mb-1 text-xs font-medium text-fg-2">Sign in with</legend>
            {[...browsers.map((b) => ({ id: b.id, label: b.name, hint: b.isDefault ? 'Your default browser' : '' })),
              { id: PRIVATE, label: 'Private window', hint: 'Opens in Made Studio and shares no cookies with your browsers. Google sign-in may refuse it.' }].map((b) => (
              <label key={b.id} className={cx('flex gap-2 rounded-sm border px-2.5 py-2', browser === b.id ? 'border-accent' : 'border-line-strong')}>
                <input type="radio" name="browser" className="mt-0.5 accent-(--accent)" checked={browser === b.id} onChange={() => setBrowser(b.id)} />
                <span><span className="block">{b.label}</span>{b.hint && <span className="block text-2xs text-fg-3">{b.hint}</span>}</span>
              </label>
            ))}
          </fieldset>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
  return (
    <Dialog open onClose={cancel} title={`Sign in ${editor.name}`} description={`${PROVIDER_LABEL[editor.provider]} · a separate account, kept in its own sign-in folder`}
      footer={<>
        {editor.provider === 'codex' && state.stage !== 'done' && <Button variant="ghost" onClick={chooseAgain}>Choose another browser</Button>}
        {editor.provider === 'claude' && state.stage === 'window' && <Button variant="ghost" icon={ExternalLink} onClick={() => void attempt(() => api('editors.signInExternal', { id: editor.id }))}>Use my browser instead</Button>}
        <span className="flex-1" />
        {state.stage === 'failed' || state.stage === 'cancelled'
          ? <><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" icon={LogIn} onClick={() => (editor.provider === 'codex' ? openChosen() : start(editor.id))}>Try again</Button></>
          : <Button onClick={cancel}>Cancel</Button>}
      </>}>
      <div className="min-h-36" role="status" aria-live="polite" data-stage={state.stage}>
        {state.stage === 'starting' && <div className="h-36"><Spinner label={STAGE_TEXT.starting} /></div>}
        {state.stage === 'window' && (
          <div className="space-y-2 text-fg-2">
            <p className="text-fg">A private sign-in window has opened.</p>
            <p>Sign in with the {provider} account this editor should use. The window shares no cookies with your browser or other editors, so you can use a different account in each.</p>
            <p className="text-xs text-fg-3">If Google sign-in refuses the window, choose {editor.provider === 'claude' ? '“Use my browser instead” and make sure your browser is on the right account' : '“Choose another browser”'}.</p>
          </div>
        )}
        {state.stage === 'browser' && (
          <div className="space-y-2 text-fg-2">
            <p className="text-fg">The sign-in page is open in {state.name}.</p>
            <p>Sign in with the ChatGPT account this editor should use and pick its workspace. This closes by itself when you’re done.</p>
            <p className="text-xs text-fg-3">Wrong account showing? Sign out of ChatGPT in that browser, or choose another one here.</p>
          </div>
        )}
        {state.stage === 'failed' && <p role="alert" className="selectable text-bad">{state.error}</p>}
        {state.stage === 'cancelled' && <p className="text-fg-3">{STAGE_TEXT.cancelled}.</p>}
      </div>
    </Dialog>
  )
}

export function AddEditor({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (e: Editor) => void }) {
  const editors = useApp((s) => s.editors) ?? []
  const [provider, setProvider] = useState<Provider>('claude')
  const [name, setName] = useState('')
  const [mode, setMode] = useState<'new' | 'computer'>('new')
  const [busy, setBusy] = useState(false)
  const computerTaken = editors.some((e) => e.provider === provider && !e.managed)
  useEffect(() => { if (open) { setName(''); setMode('new'); setBusy(false) } }, [open])
  useEffect(() => { if (computerTaken) setMode('new') }, [computerTaken])
  const create = async () => {
    setBusy(true)
    const editor = await attempt(() => api('editors.create', { provider, name: name.trim(), managed: mode === 'new' }), 'Editor not added')
    setBusy(false)
    if (!editor) return
    await useApp.getState().loadEditors()
    onClose()
    onCreated(editor)
  }
  return (
    <Dialog open={open} onClose={onClose} title="Add an editor" description="An editor is one Claude or ChatGPT account. Add as many as you like."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!name.trim()} onClick={create}>{mode === 'new' ? 'Add and sign in' : 'Add editor'}</Button></>}>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create() }}>
        <div className="flex items-center justify-between"><span className="text-xs font-medium text-fg-2">Account type</span>
          <Segmented label="Account type" value={provider} onChange={setProvider} options={[{ value: 'claude', label: 'Claude' }, { value: 'codex', label: 'ChatGPT · Codex' }]} /></div>
        <Field label="Name" hint="Shown when you pick who edits, for example “Claude work” or “ChatGPT Plus 2”.">
          <Input autoFocus value={name} maxLength={60} placeholder={provider === 'claude' ? 'Claude work' : 'ChatGPT personal'} onChange={(e) => setName(e.target.value)} />
        </Field>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs font-medium text-fg-2">Sign-in</legend>
          {([['new', 'A separate account', `Signs in through ${provider === 'claude' ? 'a private window' : 'the browser you choose'}. Its sign-in is stored only for this editor.`],
            ['computer', 'This computer’s existing sign-in', computerTaken ? 'Already used by another editor.' : `Uses the account ${provider === 'claude' ? 'claude auth login' : 'codex login'} signed in with.`]] as const).map(([value, label, hint]) => (
            <label key={value} className={cx('flex gap-2 rounded-sm border px-2.5 py-2', mode === value ? 'border-accent' : 'border-line-strong', value === 'computer' && computerTaken && 'opacity-45')}>
              <input type="radio" name="signin" className="mt-0.5 accent-(--accent)" checked={mode === value} disabled={value === 'computer' && computerTaken} onChange={() => setMode(value)} />
              <span><span className="block">{label}</span><span className="block text-2xs text-fg-3">{hint}</span></span>
            </label>
          ))}
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

const ROLE_OPTIONS = (Object.keys(ROLES) as RoleId[]).map((value) => ({ value, label: ROLES[value].label }))

export function EditorRow({ editor, onSignIn }: { editor: Editor; onSignIn: (e: Editor) => void }) {
  const projects = useApp((s) => s.projects)
  const models = modelsFor(editor.provider)
  const efforts = models.find((m) => m.id === editor.model)?.efforts ?? ['low', 'medium', 'high', 'xhigh', 'max']
  const save = (patch: Partial<Pick<Editor, 'name' | 'model' | 'effort' | 'role'>>) =>
    void attempt(() => api('editors.update', { id: editor.id, ...patch }), 'Editor not saved').then(() => useApp.getState().loadEditors())
  const action = (icon: LucideIcon, label: string, run: () => void, danger = false) => <Button size="sm" variant={danger ? 'danger' : 'secondary'} icon={icon} onClick={run}>{label}</Button>
  return (
    <li className="flex flex-col gap-2 border-b border-line py-3" data-editor-row={editor.name}>
      <div className="flex items-center gap-2.5">
        <Monogram editor={editor} size={26} />
        <div className="min-w-0 flex-1">
          <Input aria-label="Editor name" key={editor.name} defaultValue={editor.name} maxLength={60} className="!h-6 !border-transparent !bg-transparent !px-0 font-medium hover:!border-line-strong focus:!border-accent focus:!px-1.5"
            onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== editor.name) save({ name }) }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          <p className={cx('truncate text-2xs', editor.signedIn ? 'text-fg-3' : 'text-warn')}>
            {editor.signedIn ? editorStatus(editor) : `${PROVIDER_LABEL[editor.provider]} · ${editorStatus(editor)}`}{editor.managed ? '' : ' · this computer’s sign-in'}
            {editor.working.length > 0 && ` · editing ${editor.working.map((id) => projects.find((p) => p.id === id)?.name ?? 'a project').join(', ')}`}
          </p>
        </div>
        {editor.managed && (editor.signedIn ? action(LogOut, 'Sign out', () => void attempt(() => api('editors.signOut', { id: editor.id }), 'Not signed out').then(() => useApp.getState().loadEditors()))
          : action(LogIn, 'Sign in', () => onSignIn(editor)))}
        <IconButton label={`Remove ${editor.name}`} icon={Trash2} onClick={() => {
          const text = editor.managed ? `Remove ${editor.name}? It is signed out and its sign-in folder is deleted. Past conversations stay in your projects.` : `Remove ${editor.name}? This computer’s own sign-in is not changed.`
          if (confirm(text)) void attempt(() => api('editors.remove', { id: editor.id }), 'Not removed').then(() => useApp.getState().loadEditors())
        }} />
      </div>
      <div className="grid grid-cols-3 gap-2 pl-9">
        <Select label={`${editor.name} model`} value={editor.model} options={[...(editor.provider === 'codex' ? [{ value: '', label: 'First listed model' }] : []), ...models.map((m) => ({ value: m.id, label: m.label }))]} onChange={(model) => save({ model })} />
        <Select label={`${editor.name} reasoning effort`} value={efforts.includes(editor.effort) ? editor.effort : ''} options={efforts.map((v) => ({ value: v, label: `Effort: ${v}` }))} onChange={(effort) => save({ effort })} />
        <Select label={`${editor.name} default role`} value={editor.role} options={ROLE_OPTIONS} onChange={(role) => save({ role })} />
      </div>
    </li>
  )
}

/** The full editor list with add, rename, sign in and out, defaults and removal. */
export function EditorsManager() {
  const editors = useApp((s) => s.editors)
  const [adding, setAdding] = useState(false)
  const [signing, setSigning] = useState<Editor | null>(null)
  useEffect(() => { void useApp.getState().loadEditors() }, [])
  return (
    <div data-testid="editors-manager">
      {editors === null ? <div className="skeleton h-16 rounded-sm" /> : (
        <ul>
          {!editors.length && <li className="py-3 text-xs text-fg-3">No editors yet. Add one for each Claude or ChatGPT account you want to edit with.</li>}
          {editors.map((e) => <EditorRow key={e.id} editor={e} onSignIn={setSigning} />)}
        </ul>
      )}
      <div className="mt-3 flex gap-2"><Button icon={Plus} onClick={() => setAdding(true)}>Add editor</Button></div>
      <AddEditor open={adding} onClose={() => setAdding(false)} onCreated={(e) => { if (e.managed) setSigning(e) }} />
      <SignInDialog editor={signing} onClose={() => setSigning(null)} />
    </div>
  )
}

/** Opened from the editor picker so editors can be added without leaving the edit. */
export function EditorsDialog() {
  const open = useApp((s) => s.editorsDialog)
  return (
    <Dialog open={open} onClose={() => useApp.setState({ editorsDialog: false })} width={680} title="Editors"
      description="Each editor is one Claude or ChatGPT account with its own sign-in. Several can work at once, on different projects.">
      {open && <EditorsManager />}
    </Dialog>
  )
}
