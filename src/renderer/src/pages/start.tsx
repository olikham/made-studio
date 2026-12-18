/** Starting a video: pick a shape and it is made. Everything else has a default, kept behind the options button. */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import { LayoutTemplate, Palette, Paperclip, SlidersHorizontal, X } from 'lucide-react'
import { projectFromProposal } from '@shared/proposals'
import { formatFor, freeName, shapeOf, SHAPES, type Shape } from '@shared/shapes'
import { FORMATS, PROVIDER_LABEL, type ProjectInput, type Template } from '@shared/types'
import { Aurora } from '../aurora'
import { MANUAL, preferredEditor } from '../editors'
import { api, attempt, cx, useApp, useBusiness } from '../lib'
import { startNewStyle } from '../style-choice'
import { Field, Input, Select, Tip } from '../ui'
import { droppedPaths, importPaths } from './actions'
import { useRecords } from './business-ui'
import { brandKit } from './clients'

const NEW_STYLE = 'new'
const closed = { newProject: false, templateChoice: null, clientChoice: null, styleChoice: null, proposalChoice: null }
const round = 'inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full glass px-2.5 text-fg-2 transition-colors duration-100 hover:text-fg'

/** What each shape holds, as a little film of itself. */
const ART: Record<Shape, ReactNode> = {
  tall: (
    <span className="art bg-[#e2653c]">
      <span className="art-phone">
        {['#f2c54b', '#1a3d31', '#c9d6e2', '#e2653c', '#f2c54b'].map((c, i) => <span key={i} className="art-bar" style={{ background: c, '--n': i } as CSSProperties} />)}
      </span>
    </span>
  ),
  wide: (
    <span className="art bg-[#f0ede4] text-[#1b1a17]">
      <span className="flex items-baseline gap-[0.22em] text-[clamp(26px,4vw,64px)] leading-none font-semibold tracking-[-0.045em]">
        <span className="art-word" style={{ '--n': 0 } as CSSProperties}>Make</span><span className="art-word" style={{ '--n': 1 } as CSSProperties}>it</span>
        <em className="art-word font-display text-[1.12em] font-normal tracking-[-0.02em] text-[#d8532b]" style={{ '--n': 2 } as CSSProperties}>move</em>
      </span>
    </span>
  ),
  square: (
    <span className="art bg-[#1a3d31]">
      <span className="flex h-[46%] w-[58%] items-end gap-[8%]">
        {[0.34, 0.52, 0.46, 0.74, 1].map((h, i) => <span key={i} className="art-column" style={{ height: `${h * 100}%`, background: i === 4 ? '#f2c54b' : '#e9f1dc', '--n': i } as CSSProperties} />)}
      </span>
    </span>
  )
}

/** One shape to start from. While its video is being made it steps forward and the rest fall away. */
function Tile({ label, ratio, height, index, chosen, dim, main, onPick, children, focus }: {
  label: string; ratio: number; height: string; index: number; chosen: boolean; dim: boolean; main: boolean; onPick: () => void; children: ReactNode; focus?: React.Ref<HTMLButtonElement>
}) {
  const [shift, setShift] = useState(0)
  // The chosen one glides to the middle of the window.
  const pick = (e: React.MouseEvent) => { const r = e.currentTarget.getBoundingClientRect(); setShift(innerWidth / 2 - r.left - r.width / 2); onPick() }
  return (
    <div className="rise-in" style={{ '--i': index * 1.6 } as CSSProperties}>
      <button ref={focus} type="button" aria-label={label} disabled={dim || chosen} onClick={pick} style={chosen ? { transform: `translateX(${shift}px) scale(1.1)` } : undefined}
        className={cx('group/tile flex flex-col items-center gap-4 rounded-2xl outline-offset-8 transition-[transform,opacity,filter] duration-500 ease-out-strong', dim && 'scale-90 opacity-0 blur-md')}>
        <span className={cx('lit-hover block rounded-2xl shadow-[0_40px_90px_-40px_oklch(0_0_0/80%)]', (chosen || main) && 'halo')} style={{ height: `calc(var(--tile) * ${height})`, aspectRatio: ratio }}>
          <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit]">{children}</span>
        </span>
        <span className="text-[17px] font-medium text-fg-2 transition-colors duration-150 group-hover/tile:text-fg">{label}</span>
      </button>
    </div>
  )
}

export function Start() {
  const { newProject: open, settings, projects, templateChoice, clientChoice, styleChoice, proposalChoice } = useApp()
  const business = useBusiness()
  const editors = useApp((s) => s.editors) ?? []
  const proposals = useRecords('proposals').items ?? []
  const proposal = proposalChoice ? proposals.find((x) => x.id === proposalChoice) ?? null : null
  const clients = useRecords('clients').items ?? []
  const styles = useRecords('styles').items ?? []
  const [templates, setTemplates] = useState<Template[]>([])
  const [form, setForm] = useState<ProjectInput | null>(null)
  const [custom, setCustom] = useState(false)
  const [kit, setKit] = useState('')
  const [editorId, setEditorId] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [over, setOver] = useState(false)
  /** What is being made: a shape, "custom" or a template's id. */
  const [making, setMaking] = useState<string | null>(null)
  const busy = useRef(false)
  const first = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open || !settings) return
    setFiles([]); setCustom(false); setKit(''); setOver(false); setMaking(templateChoice)
    setEditorId(preferredEditor(editors, null, settings.defaultEditor))
    const format = FORMATS[settings.defaultFormat]
    const blank: ProjectInput = {
      name: '', client: '', type: '', description: '', brief: '', direction: '', brand: '', platform: settings.defaultFormat,
      width: format.width, height: format.height, fps: settings.defaultFps, duration: settings.defaultDuration, deadline: '', price: 0, clientId: '', styleId: styleChoice ?? localStorage.getItem('last-style') ?? ''
    }
    setForm(blank)
    void api('templates.list').then((list) => {
      setTemplates(list)
      // A template fixes the shape, so there is nothing left to pick.
      const chosen = list.find((t) => t.id === templateChoice)
      if (chosen) void make(chosen.id, blank, chosen)
      else if (templateChoice) close()
    }, () => { setTemplates([]); if (templateChoice) close() })
  }, [open])
  // A client chosen before opening (from its page) fills in once the form exists.
  useEffect(() => { if (open && form && clientChoice && !form.clientId && clients.length) chooseClient(clientChoice) }, [open, !!form, clientChoice, clients.length])
  // An accepted proposal fills the name, price, deadline, length and brief: what was agreed is not retyped.
  useEffect(() => {
    if (!open || !form || !proposal || form.name) return
    const from = projectFromProposal(proposal, new Date().toISOString().slice(0, 10))
    setForm((f) => f && { ...f, name: from.name, client: f.client || from.client, type: from.type, price: from.price,
      deadline: from.deadline, brief: from.brief, description: from.description, duration: from.duration ?? f.duration })
  }, [open, !!form, proposal?.id])

  if (!form || !settings) return null
  const set = (patch: Partial<ProjectInput>) => setForm((f) => f && { ...f, ...patch })
  function close() { if (!busy.current) useApp.setState(closed) }

  /** A client record (optionally one of its brands) fills the client name and brand guidelines from its brand kit. */
  function chooseClient(value: string) {
    setKit(value)
    if (!form) return
    const [cid, bid] = value.split(':')
    const client = clients.find((c) => c.id === cid)
    if (!client) return set({ clientId: '', client: '', brand: '' })
    const brand = client.brands.find((b) => b.id === bid)
    set({ clientId: client.id, client: brand?.name ? `${client.name} · ${brand.name}` : client.name, brand: brandKit(client, brand) })
  }
  const clientOptions = [{ value: '', label: 'None' }, ...clients.flatMap((c) => [
    { value: c.id, label: c.company ? `${c.name} · ${c.company}` : c.name },
    ...c.brands.filter((b) => b.name).map((b) => ({ value: `${c.id}:${b.id}`, label: `${c.name} › ${b.name}` }))])]

  // The last style used may have been deleted since.
  const style = styles.find((x) => x.id === form.styleId)

  async function make(id: string, input: ProjectInput, template?: Template) {
    if (busy.current) return
    busy.current = true
    setMaking(id)
    const studio = settings!.businessName
    // The templates sign off with a stand-in until a name is known.
    const params = Object.fromEntries((template?.params ?? []).filter((p) => p.enabled && p.value === 'Your studio' && studio).map((p) => [p.key, studio]))
    // Footage and templates need the full editor; everything else is composed from scenes.
    const compose = !template && !files.length
    const styleId = styles.some((x) => x.id === input.styleId) ? input.styleId : ''
    const project = await attempt(() => api('projects.create', { ...input, name: input.name.trim() || freeName(projects.map((p) => p.name)), styleId, ...(template ? { templateId: template.id, params } : { compose }) }), 'Could not create the project')
    if (project) {
      if (editorId) localStorage.setItem(`editor:${project.id}`, editorId)
      if (proposal) await attempt(() => api('records.save', { kind: 'proposals', id: proposal.id, data: { ...proposal, projectId: project.id } }), 'The proposal was not linked to the project')
      await importPaths(project.id, files)
      await useApp.getState().loadProjects()
      if (template || (!compose && input.brief.trim())) {
        sessionStorage.setItem(`draft:${project.id}`, template
          ? `This project starts from the template "${template.name}". Adapt it to the ${business ? 'client ' : ''}brief in PROJECT_CONTEXT.md: replace its copy, colours and media with ${business ? "this client's" : 'the ones it asks for'}, keep its structure and motion. Use the imported assets where they fit.`
          : `Build the first cut of this video from the ${business ? 'client ' : ''}brief in PROJECT_CONTEXT.md, using the imported assets where they fit.`)
      }
      localStorage.setItem('last-style', styleId)
      useApp.getState().go('workspace', project.id)
    }
    busy.current = false
    setMaking(null)
    if (project || template) useApp.setState(closed)
  }
  const makeShape = (shape: Shape) => {
    const platform = formatFor(shape, settings.defaultFormat)
    void make(shape, { ...form, platform, width: FORMATS[platform].width, height: FORMATS[platform].height })
  }
  const makeTemplate = (t: Template) => void make(t.id, { ...form, platform: t.platform, width: t.width, height: t.height, fps: t.fps, duration: t.duration }, t)

  const usual = settings.defaultFormat === 'custom' ? 'wide' : shapeOf(FORMATS[settings.defaultFormat].width, FORMATS[settings.defaultFormat].height)
  const ok = (n: number) => Number.isInteger(n) && n >= 160 && n <= 7680 && n % 2 === 0
  const size = { wrong: custom && !(ok(form.width) && ok(form.height)), ratio: Math.min(2.4, Math.max(0.45, form.width / form.height || 1)) }
  const started = templates.find((t) => t.id === making)
  const addFiles = (paths: string[]) => setFiles((now) => [...new Set([...now, ...paths])])

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Popup initialFocus={first} data-testid="start" className="start fixed inset-0 z-40 isolate flex flex-col bg-chrome outline-none [--tile:min(50vh,30vw)] data-[custom]:[--tile:min(50vh,23vw)]" data-custom={custom || undefined}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={(e) => { if (e.currentTarget === e.target) setOver(false) }}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(droppedPaths(e.dataTransfer.files)) }}>
          <Aurora theme={settings.theme} accent={settings.accent} />
          <Dialog.Title className="sr-only">New video</Dialog.Title>
          <div className="drag h-11 shrink-0" />
          <div className={cx('flex shrink-0 items-center justify-end gap-2 px-8 transition-opacity duration-200', making && 'pointer-events-none opacity-0')}>
            {style && <Tip label="No style"><button type="button" aria-label={`Do not use ${style.name}`} onClick={() => set({ styleId: '' })} className={cx(round, 'group/style px-3 text-xs')}>
              <Palette size={14} className="text-accent" /><span data-own className="max-w-48 truncate">{style.name}</span><X size={12} className="opacity-50 group-hover/style:opacity-100" /></button></Tip>}
            <Tip label={files.length ? `${files.length} to add. Click to clear` : 'Add footage'}>
              <button type="button" aria-label={files.length ? 'Clear footage' : 'Add footage'} className={cx(round, files.length > 0 && '!text-accent')}
                onClick={async () => (files.length ? setFiles([]) : addFiles(await api('dialog.files', { title: 'Choose source media' })))}>
                <Paperclip size={16} />{files.length > 0 && <span className="tnum text-[13px] font-semibold">{files.length}</span>}
              </button>
            </Tip>
            <Popover.Root>
              <Tip label="Options"><Popover.Trigger aria-label="Options" className={round}><SlidersHorizontal size={16} /></Popover.Trigger></Tip>
              <Popover.Portal>
                <Popover.Positioner sideOffset={8} align="end" className="z-50">
                  <Popover.Popup className="pop grid w-80 grid-cols-2 gap-3 rounded-lg bg-panel p-4 shadow-(--shadow) outline-none" data-testid="start-options">
                    <Popover.Title className="sr-only">Options</Popover.Title>
                    <Field label="Name" className="col-span-2"><Input value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} /></Field>
                    {business && clients.length > 0 && <Field label="Client" className="col-span-2"><Select label="Client" value={kit} onChange={chooseClient} options={clientOptions} /></Field>}
                    <Field label="Style" className="col-span-2"><Select label="Style" value={style?.id ?? ''} onChange={(styleId) => { if (styleId === NEW_STYLE) { close(); startNewStyle() } else set({ styleId }) }}
                      options={[{ value: '', label: 'None' }, ...styles.map((x) => ({ value: x.id, label: x.name })), { value: NEW_STYLE, label: 'Make a style…' }]} /></Field>
                    <Field label="Editor" className="col-span-2"><Select label="Editor" value={editorId} onChange={setEditorId}
                      options={[...editors.map((e) => ({ value: e.id, label: `${e.name} · ${PROVIDER_LABEL[e.provider]}${e.signedIn ? '' : ' (not signed in)'}` })), { value: MANUAL, label: 'Manual handoff' }]} /></Field>
                    <Field label="Width"><Input type="number" step={2} value={form.width} onChange={(e) => { setCustom(true); set({ width: Number(e.target.value) }) }} /></Field>
                    <Field label="Height"><Input type="number" step={2} value={form.height} onChange={(e) => { setCustom(true); set({ height: Number(e.target.value) }) }} /></Field>
                    <Field label="Seconds"><Input type="number" min={1} step="any" value={form.duration} onChange={(e) => set({ duration: Number(e.target.value) })} /></Field>
                    <Field label="Frames a second"><Select label="Frames a second" value={String(form.fps)} options={[24, 25, 30, 50, 60].map((f) => ({ value: String(f), label: String(f) }))} onChange={(v) => set({ fps: Number(v) })} /></Field>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
            <Tip label="Close" keys="Esc"><Dialog.Close aria-label="Close" className={round}><X size={17} /></Dialog.Close></Tip>
          </div>

          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-10 px-8 pb-6">
            {form.name && !making && <p data-own className="max-w-[70vw] truncate font-display text-[44px] leading-none">{form.name}</p>}
            {started ? (
              <div role="status" aria-label={`Making ${started.name}`} className="halo appear h-[calc(var(--tile)*0.8)] overflow-hidden rounded-2xl bg-stage" style={{ aspectRatio: `${started.width}/${started.height}` }}>
                {started.thumbUrl && <img src={started.thumbUrl} alt="" className="size-full object-cover" />}
              </div>
            ) : (
              <div className="flex items-center justify-center gap-[clamp(28px,4vw,72px)]">
                {SHAPES.map(({ id, label }, i) => (
                  <Tile key={id} label={label} index={i} ratio={{ tall: 9 / 16, wide: 16 / 9, square: 1 }[id]} height={{ tall: '1', wide: '0.74', square: '0.83' }[id]}
                    main={!making && !custom && id === usual} chosen={making === id} dim={!!making && making !== id} focus={id === usual ? first : undefined} onPick={() => makeShape(id)}>{ART[id]}</Tile>
                ))}
                {custom && <Tile label="Custom" index={0} ratio={size.ratio} height={String(Math.min(1, 1.3 / size.ratio).toFixed(3))} main={!making && !size.wrong} chosen={making === 'custom'} dim={!!making && making !== 'custom'}
                  onPick={() => { if (!size.wrong) void make('custom', { ...form, platform: 'custom' }) }}>
                  <span className={cx('flex size-full items-center justify-center border-2 border-dashed rounded-[inherit]', size.wrong ? 'border-bad' : 'border-accent/60')}><span className="tnum text-xs text-fg-2">{form.width}×{form.height}</span></span>
                </Tile>}
              </div>
            )}
            {making && !started && <span role="status" className="sr-only">Making your video</span>}
          </div>

          {templates.length > 0 && (
            <div data-testid="start-templates" className={cx('no-scrollbar mx-auto flex max-w-full shrink-0 items-end gap-4 overflow-x-auto px-8 pt-3 pb-10 transition-opacity duration-300', making && 'pointer-events-none opacity-0')}>
              {templates.map((t, i) => (
                <div key={t.id} className="rise-in shrink-0" style={{ '--i': 6 + Math.min(i, 8) } as CSSProperties}>
                  <Tip label={t.name} side="top">
                    <button type="button" aria-label={`Start from ${t.name}`} onClick={() => makeTemplate(t)} className="lit-hover block h-20 overflow-hidden rounded-lg border border-[var(--glass-edge)] bg-stage" style={{ aspectRatio: `${t.width}/${t.height}` }}>
                      {t.thumbUrl ? <img src={t.thumbUrl} alt="" className="size-full object-cover" /> : <LayoutTemplate size={18} strokeWidth={1.5} className="mx-auto text-fg-4" />}
                    </button>
                  </Tip>
                </div>
              ))}
            </div>
          )}
          {over && <div aria-hidden className="pointer-events-none absolute inset-3 z-10 rounded-2xl border-2 border-accent shadow-[inset_0_0_120px_-20px_var(--accent)]" />}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
