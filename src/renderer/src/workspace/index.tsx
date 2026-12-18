import { useEffect, useRef, useState } from 'react'
import { ProjectName } from './project-name'
import { remainingLabel, renderRemaining } from '@shared/render-time'
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels'
import { toast } from 'sonner'
import { ArrowLeft, Copy, Redo2, Sparkles, Wand, Undo2, CircleAlert, CircleCheck, CircleX, Clapperboard, Component, Ellipsis, Film, FolderSearch, Images, Info, LayoutTemplate, ListChecks, Captions, Subtitles, PanelBottom, PanelLeft, PanelRight, ShieldCheck, Shapes } from 'lucide-react'
import { FORMATS, type FormatId, type Project, type RenderSettings } from '@shared/types'
import { keyLabel } from '@shared/shortcuts'
import { CAPTION_LOOKS, captionBrand, onAccent, type CaptionLook } from '@shared/caption-track'
import { VERSION_ASPECTS, VERSION_INFO, aspectOf, versionSize, type VersionAspect } from '@shared/versions'
import { HOOK_NAMES, hookLabel, type HookState } from '@shared/hooks'
import { ActionEditor, preferredEditor, useActionEditor } from '../editors'
import { api, attempt, cx, shortcutFor, timecode, useApp, useBusiness, useShortcuts } from '../lib'
import { Button, Dialog, Empty, Field, IconButton, Menu, Select, Spinner, StatusDot, Switch, Textarea, statusOptions } from '../ui'
import { SaveComponentDialog, SaveTemplateDialog } from '../pages/library-dialogs'
import { Composer } from '../compose'
import { ExportScreen } from '../compose/export'
import { useComposition } from '../compose/use-compose'
import { AgentPanel } from './agent'
import { LeftPanel } from './left'
import { Preview } from './preview'
import { Dock, zoomToSelection } from './timeline'
import { VERSION_BRIEF, addMarker, mark, player, seek, setRate, step, stepHistory, toggle, useWork } from './store'

function Validation({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { validation, checking } = useWork()
  const ICON = { error: CircleX, warning: CircleAlert, info: Info }
  return (
    <Dialog open={open} onClose={onClose} width={680} title="Composition check" description="hyperframes check: lint, runtime, layout, motion, contrast and audio."
      footer={<>
        <Button onClick={() => void useWork.getState().check()} busy={checking}>Run again</Button>
        <Button variant="primary" disabled={!validation || (validation.ok && !validation.warningCount)} onClick={() => {
          const list = validation!.findings.filter((f) => f.severity !== 'info').slice(0, 20).map((f) => `- [${f.severity}] ${f.code}${f.time !== null ? ` at ${f.time.toFixed(2)}s` : ''}: ${f.message}`).join('\n')
          useWork.setState({ draft: `Fix these problems reported by hyperframes check:\n${list || validation!.failure}` })
          onClose()
        }}>Send problems to the agent</Button>
      </>}>
      {checking ? <div className="h-40"><Spinner label="Checking the composition in a headless browser" /></div> : validation && (
        <div data-testid="validation-result" data-ok={validation.ok}>
          <p className="flex items-center gap-2 font-medium">
            {validation.ok ? <CircleCheck size={16} className="text-ok" /> : <CircleX size={16} className="text-bad" />}
            {validation.ok ? 'Passed' : 'Failed'} · {validation.errorCount} errors · {validation.warningCount} warnings
          </p>
          {validation.failure && <pre className="selectable mt-2 rounded-sm bg-chrome p-2 font-mono text-2xs whitespace-pre-wrap text-bad">{validation.failure}</pre>}
          <ul className="mt-2">
            {validation.findings.map((f, i) => { const Icon = ICON[f.severity]; return (
              <li key={i} className="flex gap-2 border-t border-line py-2">
                <Icon size={14} aria-label={f.severity} className={cx('mt-0.5 shrink-0', f.severity === 'error' ? 'text-bad' : f.severity === 'warning' ? 'text-warn' : 'text-fg-3')} />
                <div className="selectable min-w-0 flex-1 text-xs"><p>{f.message}</p><p className="font-mono text-2xs text-fg-3">{[f.category, f.code, f.selector, f.file].filter(Boolean).join(' · ')}</p>{f.fix && <p className="text-fg-2">{f.fix}</p>}</div>
                {f.time !== null && <button type="button" className="tnum h-fit rounded-sm bg-accent-soft px-1 font-mono text-2xs text-accent" onClick={() => { seek(f.time!); onClose() }}>{timecode(f.time)}</button>}
              </li>
            ) })}
          </ul>
        </div>
      )}
    </Dialog>
  )
}

/** Writes the captions files beside the renders and shows them in Explorer. */
async function exportCaptions(projectId: string) {
  const result = await attempt(() => api('captions.export', { projectId }), 'Could not make the captions')
  if (result === null) toast.info('No captions to make', { description: 'Captions come from logged speech that plays on the timeline. Log the footage first.' })
  else if (result) toast.success(`Captions saved · ${result.cues} ${result.cues === 1 ? 'cue' : 'cues'}`, { action: { label: 'Show', onClick: () => void api('shell.reveal', { path: result.srt }) } })
}

/** Captions drawn on the video (W1): choose a look, then they are added as the top track. */
function CaptionsDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const business = useBusiness()
  const [look, setLook] = useState<CaptionLook>('clean')
  const [busy, setBusy] = useState(false)
  const brand = captionBrand(project.brand)
  const sample = (l: CaptionLook) => {
    const on = l === 'bold' ? { background: brand.accent, color: onAccent(brand.accent), padding: '0 0.12em', borderRadius: '0.14em' } : l === 'minimal' ? { opacity: 1 } : { color: brand.accent }
    const base = l === 'bold' ? 'font-black uppercase' : l === 'minimal' ? 'text-xs font-medium' : 'font-bold'
    return <span className={cx('text-white', base)} style={{ fontFamily: `"${brand.font}", Inter, system-ui, sans-serif`, textShadow: '0 1px 4px rgb(0 0 0/60%)' }}>
      <span style={l === 'minimal' ? { opacity: 0.55 } : undefined}>this is </span><span style={on}>how</span><span style={l === 'minimal' ? { opacity: 0.55 } : undefined}> it reads</span>
    </span>
  }
  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose() }} title="Add captions to the video"
      description="Made from the logged speech on the timeline, word-timed, in the brand's font and colour, inside the platform's safe area. They go on the top track; running this again replaces them and Undo takes them off."
      footer={<>
        <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} onClick={async () => {
          setBusy(true)
          const result = await attempt(() => api('captions.burn', { projectId: project.id, look }), 'Could not add captions')
          setBusy(false)
          if (!result) return
          onClose()
          toast.success(`Captions on the video · ${result.cues} ${result.cues === 1 ? 'group' : 'groups'}`, { description: 'Undo (Ctrl+Z) takes them off.' })
        }}>Add to the video</Button>
      </>}>
      <div role="radiogroup" aria-label="Caption look" className="grid grid-cols-3 gap-2">
        {(Object.keys(CAPTION_LOOKS) as CaptionLook[]).map((l) => (
          <button key={l} type="button" role="radio" aria-checked={look === l} onClick={() => setLook(l)}
            className={cx('flex flex-col gap-2 rounded-lg border p-3 text-left', look === l ? 'border-accent bg-hover' : 'border-line hover:bg-hover')}>
            <span className="flex h-14 items-end justify-center rounded-md bg-[linear-gradient(160deg,#3a4250,#15181d)] px-2 pb-2 text-center text-sm">{sample(l)}</span>
            <span className="text-xs font-medium">{CAPTION_LOOKS[l].label}</span>
            <span className="text-2xs text-fg-3">{CAPTION_LOOKS[l].hint}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-2xs text-fg-3">Font {brand.font} · highlight {brand.accent}{project.brand.trim() ? '' : business ? ' (house look; add a brand kit to the client to use theirs)' : ' (house look; add brand guidelines in Brief to use yours)'}</p>
    </Dialog>
  )
}

/** The editor chosen in this project's editor panel, or the one it would start on. */
const useProjectEditor = (project: Project) => preferredEditor(useApp((s) => s.editors) ?? [], localStorage.getItem(`editor:${project.id}`), useApp((s) => s.settings?.defaultEditor ?? ''))

/** Platform versions (W2): a linked copy at the new frame, and the reflow brief for the editor. */
function VersionDialog({ project, aspect, onClose }: { project: Project; aspect: VersionAspect | null; onClose: () => void }) {
  const [send, setSend] = useState(true)
  const [busy, setBusy] = useState(false)
  const choice = useActionEditor('version', useProjectEditor(project)), ready = choice.ready
  if (!aspect) return null
  const info = VERSION_INFO[aspect]
  const size = versionSize(aspect, project)
  return (
    <Dialog open onClose={() => !busy && onClose()} title={`Make a ${info.label} version`}
      description={`A linked copy at ${size.width}×${size.height} for ${info.for}. Made Studio sets the canvas; your editor reflows every scene into the new frame, keeping the timing and brand, with text in the safe zone and no cropped faces.`}
      footer={<>
        <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="primary" icon={Copy} busy={busy} onClick={async () => {
          const editorId = send && ready ? await choice.start() : null
          if (send && ready && !editorId) return
          setBusy(true)
          const made = await attempt(() => api('projects.version', { id: project.id, aspect }), 'Could not make the version')
          setBusy(false)
          if (!made) return
          if (editorId) localStorage.setItem(`editor:${made.project.id}`, editorId)
          sessionStorage.setItem(VERSION_BRIEF(made.project.id), JSON.stringify({ text: made.instruction, send: send && ready }))
          onClose()
          await useApp.getState().loadProjects()
          useApp.getState().go('workspace', made.project.id)
          toast.success(`${made.project.name} made`, { description: send && ready ? `The reflow brief went to ${choice.editor!.name}. Check and review it as usual.` : 'The reflow brief is in the editor panel, ready to send.' })
        }}>Make the version</Button>
      </>}>
      <Switch checked={send && ready} onChange={(v) => ready && setSend(v)} label="Send the reflow brief to the editor straight away"
        hint={ready ? 'Then the usual check and review round.' : 'The editor chosen is not signed in: the brief waits in the editor panel.'} />
      <div className="mt-3"><ActionEditor choice={choice} label="Reflow with" disabled={busy} /></div>
    </Dialog>
  )
}

/** Hook variants for testing (W3): two or three openings, each made by the editor and kept in the history. */
function HooksDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const settings = useApp((s) => s.settings!)
  const renders = useApp((s) => s.renders)
  const suggest = useActionEditor('hookIdeas'), maker = useActionEditor('hookVariants', useProjectEditor(project))
  const [state, setState] = useState<HookState | null>(null)
  const [ideas, setIdeas] = useState(['', '', ''])
  const [busy, setBusy] = useState<'draft' | 'make' | null>(null)
  const editor = maker.ready ? maker.editor : null
  const load = () => void attempt(() => api('hooks.state', { projectId: project.id })).then((x) => x && setState(x))
  useEffect(() => { if (open) load() }, [open, project.id])
  // While the editor works through the ideas, follow along.
  useEffect(() => { if (!open || !state?.running) return; const t = setInterval(load, 1500); return () => clearInterval(t) }, [open, state?.running])
  const count = ideas.filter((i) => i.trim()).length
  const range = state?.range
  const renderDraft = async (name: (typeof HOOK_NAMES)[number]) => {
    const job = await attempt(() => api('render.enqueue', { projectId: project.id, settings: { preset: 'custom', format: 'mp4', quality: 'draft', fps: project.fps, resolution: 'native', gpu: settings.renderGpu, variant: name } }), `Could not queue ${hookLabel(name)}`)
    return !!job
  }
  return (
    <Dialog open={open} onClose={onClose} width={620} title="Try other hooks"
      description={range ? `Each idea becomes its own version of the opening (${range.start.toFixed(1)}–${range.end.toFixed(1)}s${range.scene ? `, scene 1 “${range.scene}”` : ''}). The editor changes nothing after it. Each one is kept in the project's history; the project goes back to the original afterwards.` : undefined}
      footer={<>
        <ActionEditor choice={maker} label="Make with" disabled={!!state?.running} />
        <span className="flex-1" />
        <Button variant="ghost" onClick={onClose}>Close</Button>
        <Button variant="primary" icon={Sparkles} busy={busy === 'make' || !!state?.running} disabled={count < 2 || !editor || !!state?.running} onClick={async () => {
          if (!(await maker.start())) return
          setBusy('make')
          const made = await attempt(() => api('hooks.make', { projectId: project.id, ideas, agent: editor!.provider, editorId: editor!.id }), 'Could not start the hook variants')
          setBusy(null)
          if (made) { toast.success(`Making ${made.total} hook variants`, { description: `${editor!.name} makes one at a time. Follow each in the editor panel.` }); load() }
        }}>{state?.running ? `Making ${hookLabel(HOOK_NAMES[Math.min(state.done, state.total - 1)])} (${state.done + 1} of ${state.total})` : `Make ${count >= 2 ? count : ''} variants`}</Button>
      </>}>
      <div className="flex flex-col gap-2" data-testid="hook-ideas">
        <div className="flex items-center justify-between">
          <span className="label">Hook ideas</span>
          <span className="flex items-center gap-2"><ActionEditor choice={suggest} disabled={!!busy} /><Button size="sm" icon={Wand} busy={busy === 'draft'} disabled={!suggest.ready || !!busy || !!state?.running} onClick={async () => {
            const editorId = await suggest.start()
            if (!editorId) return
            setBusy('draft')
            const result = await attempt(() => api('ai.hooks', { projectId: project.id, editorId }), 'No ideas this time')
            setBusy(null)
            if (result) { setIdeas([...result.ideas, '', '', ''].slice(0, 3)); toast.success(`${result.editor} suggested ${result.ideas.length} hooks`, { description: 'Edit them freely before making the variants.' }) }
          }}>Suggest ideas</Button></span>
        </div>
        {ideas.map((idea, i) => (
          <Field key={i} label={hookLabel(HOOK_NAMES[i])}>
            <Textarea aria-label={hookLabel(HOOK_NAMES[i])} rows={2} value={idea} disabled={!!state?.running} placeholder={['Open on the finished result, then “Here’s how we made it in a day.”', 'A question on screen: “Still editing every video yourself?”', 'The product in close-up with the strongest line from the talk.'][i]}
              onChange={(e) => setIdeas(ideas.map((x, j) => (j === i ? e.target.value : x)))} />
          </Field>
        ))}
        {!editor && <p className="text-2xs text-warn">Choose an editor that is signed in to make the variants.</p>}
        {state?.error && <p className="text-2xs text-bad">{state.error}</p>}
      </div>
      {!!state?.variants.length && (
        <div className="mt-4 border-t border-line pt-3" data-testid="hook-variants">
          <div className="mb-2 flex items-center justify-between">
            <span className="label">Variants</span>
            <Button size="sm" icon={Film} disabled={!!state.running} onClick={async () => {
              let n = 0
              for (const v of state.variants) if (await renderDraft(v.name)) n++
              if (n) toast.success(`${n} draft ${n === 1 ? 'render' : 'renders'} queued`, { description: 'Compare any two in the render queue.', action: { label: 'View queue', onClick: () => useApp.getState().go('renders') } })
            }}>Render all as drafts</Button>
          </div>
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
            {state.variants.map((v) => {
              const latest = renders.filter((r) => r.projectId === project.id && r.settings.variant === v.name).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
              return (
                <li key={v.name} className="flex items-center gap-3 px-3 py-2 text-xs" data-hook={v.name}>
                  <span className="min-w-0 flex-1"><span className="block font-medium">{v.label}</span><span className="block truncate text-2xs text-fg-3">{v.idea || 'No idea recorded'}{latest ? ` · render ${latest.status}` : ''}</span></span>
                  <Button size="sm" variant="ghost" disabled={!!state.running} onClick={async () => {
                    if (await attempt(() => api('hooks.use', { projectId: project.id, name: v.name }).then(() => true), 'Could not switch')) toast.success(`${v.label} is in the project now`, { description: 'Undo (Ctrl+Z) goes back.' })
                  }}>Use this one</Button>
                  <Button size="sm" variant="ghost" icon={Film} disabled={!!state.running} onClick={async () => { if (await renderDraft(v.name)) toast.success(`${v.label} draft queued`) }}>Draft</Button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Dialog>
  )
}

function VersionsMenu({ project, onMake }: { project: Project; onMake: (a: VersionAspect) => void }) {
  const projects = useApp((s) => s.projects)
  const rootId = project.versionOf || project.id
  const root = projects.find((p) => p.id === rootId) ?? project
  const family = [root, ...projects.filter((p) => p.versionOf === rootId)]
  const shapes = new Set(family.map((p) => aspectOf(p.width, p.height)))
  return (
    <Menu align="end" trigger={<Button variant="ghost" icon={Copy} data-testid="versions">{family.length > 1 ? `Versions · ${family.length}` : 'Versions'}</Button>} items={[
      ...family.map((p) => ({ label: `${p.id === root.id ? 'Original' : 'Version'} · ${p.width}×${p.height}${p.id === project.id ? ' (open)' : ''}`, icon: Film, disabled: p.id === project.id, onSelect: () => useApp.getState().go('workspace', p.id) })),
      'separator' as const,
      ...VERSION_ASPECTS.map((a) => ({ label: `Make a version at ${VERSION_INFO[a].label}…`, icon: Copy, disabled: shapes.has(a), onSelect: () => onMake(a) }))
    ]} />
  )
}

function RenderDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const settings = useApp((s) => s.settings!)
  const [form, setForm] = useState<RenderSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const all = useApp((s) => s.projects)
  const versions = all.filter((p) => p.versionOf === project.id)
  const [also, setAlso] = useState(true)
  const fits = (id: FormatId) => { const f = FORMATS[id]; return id === 'custom' || (f.width === project.width && f.height === project.height) || (f.width === project.width * 2 && f.height === project.height * 2) }
  useEffect(() => {
    if (open) setForm({ preset: fits(project.platform) ? project.platform : 'custom', format: 'mp4', quality: settings.renderQuality, fps: project.fps, resolution: 'native', gpu: settings.renderGpu })
  }, [open])
  if (!form) return null
  const set = (patch: Partial<RenderSettings>) => setForm({ ...form, ...patch })
  const size = form.preset === 'custom' ? project : FORMATS[form.preset]
  return (
    <Dialog open={open} onClose={onClose} title="Render" description={`${project.name} · output ${size.width}×${size.height}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon={Film} busy={busy} onClick={async () => {
        setBusy(true)
        const job = await attempt(() => api('render.enqueue', { projectId: project.id, settings: form }), 'Could not queue the render')
        // Each version renders at its own composition size with the same quality and format.
        let extra = 0
        if (job && also) for (const v of versions) if (await attempt(() => api('render.enqueue', { projectId: v.id, settings: { ...form, preset: 'custom', fps: v.fps } }), `Could not queue ${v.name}`)) extra++
        setBusy(false)
        if (job) { onClose(); toast.success(extra ? `Added to the render queue with ${extra} ${extra === 1 ? 'version' : 'versions'}` : 'Added to the render queue', { action: { label: 'View queue', onClick: () => useApp.getState().go('renders') } }) }
      }}>Add to queue</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Preset" className="col-span-2" hint="Presets of another shape are unavailable. Ask the agent to make a version at that size.">
          <Select label="Preset" value={form.preset} onChange={(preset) => set({ preset })} options={(Object.keys(FORMATS) as FormatId[]).map((id) => ({ value: id, disabled: !fits(id), label: id === 'custom' ? `Composition size · ${project.width}×${project.height}` : `${FORMATS[id].label} · ${FORMATS[id].width}×${FORMATS[id].height}` }))} />
        </Field>
        <Field label="Quality"><Select label="Quality" value={form.quality} onChange={(quality) => set({ quality })} options={[{ value: 'draft', label: 'Draft (fast)' }, { value: 'looks', label: 'Review (looks)' }, { value: 'delivery', label: 'Delivery (best)' }]} /></Field>
        <Field label="Format"><Select label="Format" value={form.format} onChange={(format) => set({ format })} options={[{ value: 'mp4', label: 'MP4 (H.264)' }, { value: 'webm', label: 'WebM' }, { value: 'mov', label: 'MOV (ProRes)' }]} /></Field>
        <Field label="Frame rate"><Select label="Frame rate" value={String(form.fps)} onChange={(v) => set({ fps: Number(v) })} options={[...new Set([project.fps, 24, 25, 30, 50, 60])].sort((a, b) => a - b).map((f) => ({ value: String(f), label: `${f} fps` }))} /></Field>
        <div className="flex items-end pb-1"><Switch checked={form.gpu && form.format === 'mp4'} onChange={(gpu) => set({ gpu })} label="GPU encode (NVENC)" hint="Encoding step only" /></div>
        {versions.length > 0 && <div className="col-span-2"><Switch checked={also} onChange={setAlso} label={`Also render the ${versions.length === 1 ? 'version' : `${versions.length} versions`}`} hint={versions.map((v) => `${v.width}×${v.height}`).join(' · ')} /></div>}
        <div className="col-span-2"><Switch checked={(form.loudness ?? (form.quality === 'delivery' ? 'platform' : 'off')) === 'platform'} onChange={(on) => set({ loudness: on ? 'platform' : 'off' })} label="Finish loudness to −14 LUFS" hint="Measures the finished mix and sets one even gain, peaks under −1 dBTP. The picture is not re-encoded." /></div>
      </div>
    </Dialog>
  )
}

export function Workspace({ projectId }: { projectId: string }) {
  const business = useBusiness()
  const sc = useShortcuts()
  const project = useApp((s) => s.projects.find((p) => p.id === projectId))
  const { busy, checking, validation, projectId: open } = useWork()
  const active = useApp((s) => s.renders.find((r) => r.projectId === projectId && (r.status === 'rendering' || r.status === 'queued')))
  const [validate, setValidate] = useState(false)
  const [render, setRender] = useState(false)
  const [versioning, setVersioning] = useState<VersionAspect | null>(null)
  const [hooking, setHooking] = useState(false)
  const [burning, setBurning] = useState(false)
  useEffect(() => { const on = () => setBurning(true); window.addEventListener('studio:captions', on); return () => window.removeEventListener('studio:captions', on) }, [])
  const [saving, setSaving] = useState<'template' | 'component' | null>(null)
  const [collapsed, setCollapsed] = useState({ left: false, right: false, bottom: false })
  const [composition, setComposition] = useComposition(projectId)
  /** A composed video can be opened in the full editor too. It stays there until it is sent back. */
  const [fine, setFine] = useState(() => localStorage.getItem(`fine-tune:${projectId}`) === '1')
  const tune = (on: boolean) => { if (on) localStorage.setItem(`fine-tune:${projectId}`, '1'); else localStorage.removeItem(`fine-tune:${projectId}`); player.current?.pause(); useWork.setState({ ready: false }); setFine(on) }
  const left = useRef<ImperativePanelHandle>(null)
  const right = useRef<ImperativePanelHandle>(null)
  const bottom = useRef<ImperativePanelHandle>(null)
  const flip = (ref: React.RefObject<ImperativePanelHandle | null>) => (ref.current?.isCollapsed() ? ref.current.expand() : ref.current?.collapse())

  useEffect(() => {
    void useWork.getState().open(projectId)
    const off = window.studio.onEvent((e) => useWork.getState().onEvent(e))
    const openRender = () => setRender(true)
    window.addEventListener('studio:render', openRender)
    return () => { off(); window.removeEventListener('studio:render', openRender) }
  }, [projectId])

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest?.('[data-recording]')) return
      // Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) step through the project's checkpoints; text fields keep their own undo.
      const key = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'z' || key === 'y') && !target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) {
        e.preventDefault()
        void stepHistory(key === 'y' || e.shiftKey ? 1 : -1)
        return
      }
      const id = shortcutFor(e, 'editor')
      if (!id) return
      const modified = e.ctrlKey || e.metaKey || e.altKey
      // Plain keys never steal from fields, menus or dialogs.
      if (!modified && target.closest('input, textarea, select, [role="dialog"], [role="menu"], [role="listbox"], [contenteditable="true"]')) return
      if (!modified && e.key === ' ' && target.closest('button, summary, a, [role="radio"]')) return
      const run: Record<string, () => void> = {
        playPause: toggle, pause: () => player.current?.pause(),
        play: () => { const p = player.current; if (!p) return; if (!p.paused) setRate(Math.min(2, useWork.getState().rate * 2)); else { setRate(1); p.play() } },
        back10: () => step(-10), prevFrame: () => step(-1), nextFrame: () => step(1), back1s: () => step(-project!.fps), fwd1s: () => step(project!.fps),
        start: () => seek(0), end: () => seek(useWork.getState().duration), markIn: () => mark('in'), markOut: () => mark('out'),
        clearRange: () => useWork.setState({ range: null }), marker: () => void addMarker(), fullscreen: () => window.dispatchEvent(new Event('studio:fullscreen')),
        zoomSelection: zoomToSelection,
        render: () => setRender(true), toggleLeft: () => flip(left), toggleRight: () => flip(right), toggleBottom: () => flip(bottom)
      }
      e.preventDefault()
      run[id]?.()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [project?.fps])

  if (!project) return <Empty icon={Film} title="Project not found" action={<Button onClick={() => useApp.getState().go('home')}>Home</Button>} />
  if (open !== projectId || composition === undefined) return <Spinner label="Opening project" />
  if (composition && !fine) return (
    <Composer project={project} view={composition} setView={setComposition} onFineTune={() => tune(true)} onExport={() => setRender(true)}>
      <ExportScreen project={project} open={render} onClose={() => setRender(false)} />
    </Composer>
  )

  // A landscape video needs a wider side than a vertical one; each shape remembers its own width.
  const shape = project.width > project.height ? 'wide' : project.width === project.height ? 'square' : 'tall'

  return (
    <div className="flex h-full min-h-0 flex-col pl-2">
      {/* The header sits on the sky like every other page; the work sits in four cards below it. */}
      <header className="flex h-12 shrink-0 items-center gap-2.5 pr-0.5 pl-0.5">
        <IconButton label="Back to Home" icon={ArrowLeft} onClick={() => useApp.getState().go('home')} />
        <ProjectName project={project} title={`${business && project.client ? `${project.client} · ` : ''}${project.width}×${project.height} · ${project.fps} fps · ${project.duration}s`} />
        <div className="relative flex shrink-0 items-center">
          <span className="pointer-events-none absolute left-2.5 z-10 flex"><StatusDot status={project.status} /></span>
          <Select label="Project status" className="w-fit !h-6.5 !rounded-full !border-transparent !bg-transparent !pr-2 !pl-6 !text-xs !text-fg-3 !shadow-none !backdrop-blur-none hover:!bg-hover hover:!text-fg" value={project.status} options={statusOptions(business)}
            onChange={async (status) => { await attempt(() => api('projects.update', { id: project.id, patch: { status } }), 'Status not changed'); await useApp.getState().loadProjects() }} />
        </div>
        <span className="flex-1" />
        {busy && <span role="status" data-testid="busy" className="flex items-center gap-2 rounded-full border border-accent/30 bg-accent-soft px-2.5 py-1 text-xs whitespace-nowrap text-accent"><span aria-hidden className="size-1.5 animate-pulse rounded-full bg-accent" />{busy === 'agent' ? 'Editor at work' : busy === 'render' ? `Rendering ${active ? `${active.progress}% · ${remainingLabel(renderRemaining(active.progress, active.startedAt)).toLowerCase()}` : ''}` : 'Saving'}</span>}
        <Button variant="ghost" icon={validation?.ok ? CircleCheck : ShieldCheck} busy={checking} disabled={busy === 'agent'} className={validation ? (validation.ok ? '!text-ok' : '!text-bad') : ''}
          onClick={() => { setValidate(true); if (!validation) void useWork.getState().check() }}>
          {validation ? (validation.ok ? 'Check passed' : `Check · ${validation.errorCount || 'some'} ${validation.errorCount === 1 ? 'problem' : 'problems'}`) : 'Check'}
        </Button>
        {composition && <Button variant="ghost" icon={Shapes} onClick={() => tune(false)}>Compose</Button>}
        <VersionsMenu project={project} onMake={setVersioning} />
        <Button variant="primary" icon={Film} onClick={() => setRender(true)} title="Ctrl+R">Render</Button>
        <Menu trigger={<button type="button" aria-label="Project actions" className="inline-flex size-7 items-center justify-center rounded-full text-fg-3 hover:bg-hover hover:text-fg"><Ellipsis size={15} /></button>}
          items={[
            { label: collapsed.left ? 'Show assets' : 'Hide assets', icon: PanelLeft, keys: keyLabel(sc.toggleLeft), onSelect: () => flip(left) },
            { label: collapsed.bottom ? 'Show timeline' : 'Hide timeline', icon: PanelBottom, keys: keyLabel(sc.toggleBottom), onSelect: () => flip(bottom) },
            { label: collapsed.right ? 'Show video' : 'Hide video', icon: PanelRight, keys: keyLabel(sc.toggleRight), onSelect: () => flip(right) },
            'separator',
            { label: 'Undo last change', icon: Undo2, keys: 'Ctrl Z', disabled: !!busy, onSelect: () => void stepHistory(-1) },
            { label: 'Redo', icon: Redo2, keys: 'Ctrl Shift Z', disabled: !!busy, onSelect: () => void stepHistory(1) },
            'separator',
            { label: 'References and style…', icon: Images, onSelect: () => window.dispatchEvent(new Event('studio:references')) },
            { label: 'Open storyboard', icon: Clapperboard, onSelect: () => window.dispatchEvent(new CustomEvent('studio:dock', { detail: 'storyboard' })) },
            { label: 'Open QA', icon: ListChecks, onSelect: () => window.dispatchEvent(new CustomEvent('studio:dock', { detail: 'qa' })) },
            { label: 'Add captions to the video…', icon: Subtitles, disabled: !!busy, onSelect: () => setBurning(true) },
            { label: 'Try other hooks…', icon: Sparkles, onSelect: () => setHooking(true) },
            { label: 'Export captions (SRT, VTT)', icon: Captions, onSelect: () => void exportCaptions(project.id) },
            'separator',
            { label: 'Save as template', icon: LayoutTemplate, disabled: !!busy, onSelect: () => setSaving('template') },
            { label: 'Save a component', icon: Component, onSelect: () => setSaving('component') },
            { label: 'Find new files in assets folder', icon: FolderSearch, onSelect: async () => {
              const result = await attempt(() => api('assets.rescan', { projectId: project.id }), 'Could not scan')
              if (result) { toast.success(result.added ? `Added ${result.added} ${result.added === 1 ? 'file' : 'files'} to the asset list` : 'No new files'); window.dispatchEvent(new CustomEvent('studio:assets')) }
            } }
          ]} />
      </header>

      {/* The video has the whole right side. The work sits beside it: assets and conversation, over the timeline. */}
      <PanelGroup key={shape} direction="horizontal" autoSaveId={`workspace-video-${shape}`} className="ws ws-card min-h-0 flex-1">
        <Panel id="work" order={1} minSize={40}>
          <PanelGroup direction="vertical" autoSaveId="workspace-work-rows">
            <Panel id="top" order={1} minSize={35}>
              <PanelGroup direction="horizontal" autoSaveId="workspace-work-columns">
                <Panel ref={left} id="left" order={1} defaultSize={30} minSize={22} maxSize={50} collapsible collapsedSize={0}
                  onCollapse={() => setCollapsed((c) => ({ ...c, left: true }))} onExpand={() => setCollapsed((c) => ({ ...c, left: false }))}>
                  {!collapsed.left && <LeftPanel project={project} />}
                </Panel>
                <PanelResizeHandle />
                <Panel id="conversation" order={2} minSize={45}><AgentPanel project={project} /></Panel>
              </PanelGroup>
            </Panel>
            <PanelResizeHandle />
            <Panel ref={bottom} id="dock" order={2} defaultSize={30} minSize={16} collapsible collapsedSize={6}
              onCollapse={() => setCollapsed((c) => ({ ...c, bottom: true }))} onExpand={() => setCollapsed((c) => ({ ...c, bottom: false }))}>
              <Dock project={project} />
            </Panel>
          </PanelGroup>
        </Panel>
        <PanelResizeHandle />
        {/* Hidden, the player stays loaded: it drives the playhead. */}
        <Panel ref={right} id="video" order={2} defaultSize={shape === 'tall' ? 32 : shape === 'square' ? 37 : 41} minSize={20} maxSize={60} collapsible collapsedSize={0}
          onCollapse={() => setCollapsed((c) => ({ ...c, right: true }))} onExpand={() => setCollapsed((c) => ({ ...c, right: false }))}>
          <div className="h-full" inert={collapsed.right}><Preview project={project} /></div>
        </Panel>
      </PanelGroup>
      <Validation open={validate} onClose={() => setValidate(false)} />
      <RenderDialog project={project} open={render} onClose={() => setRender(false)} />
      <VersionDialog project={project} aspect={versioning} onClose={() => setVersioning(null)} />
      <HooksDialog project={project} open={hooking} onClose={() => setHooking(false)} />
      <CaptionsDialog project={project} open={burning} onClose={() => setBurning(false)} />
      <SaveTemplateDialog open={saving === 'template'} project={project} onClose={() => setSaving(null)} />
      <SaveComponentDialog open={saving === 'component'} project={project} onClose={() => setSaving(null)} />
    </div>
  )
}
