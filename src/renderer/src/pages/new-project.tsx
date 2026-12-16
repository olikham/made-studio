import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Upload, X } from 'lucide-react'
import { FORMATS, PROVIDER_LABEL, type FormatId, type ProjectInput, type Template } from '@shared/types'
import { api, attempt, cx, useApp, useBusiness } from '../lib'
import { MANUAL, preferredEditor } from '../editors'
import { Button, Dialog, Field, IconButton, Input, Select, Textarea } from '../ui'
import { droppedPaths, importPaths } from './actions'
import { useRecords } from './business-ui'
import { startNewStyle, StyleChoices } from '../style-choice'
import { brandKit } from './clients'
import { ParamGroups } from '../params-ui'
import { invalidValue } from '@shared/params'
import { projectFromProposal } from '@shared/proposals'

const STEPS = ['Format', 'Brief', 'Footage']

export function NewProject() {
  const { newProject: open, settings, templateChoice, clientChoice, styleChoice, proposalChoice } = useApp()
  const business = useBusiness()
  const proposals = useRecords('proposals').items ?? []
  const proposal = proposalChoice ? proposals.find((x) => x.id === proposalChoice) ?? null : null
  const clients = useRecords('clients').items ?? []
  const styles = useRecords('styles').items ?? []
  const [kit, setKit] = useState('')
  const editors = useApp((s) => s.editors) ?? []
  const [templates, setTemplates] = useState<Template[]>([])
  const [templateId, setTemplateId] = useState('')
  const [editorId, setEditorId] = useState('')
  const [step, setStep] = useState(0)
  const [form, setForm] = useState<ProjectInput | null>(null)
  const [files, setFiles] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!open || !settings) return
    const format = FORMATS[settings.defaultFormat]
    setStep(0)
    setFiles([])
    setTemplateId(templateChoice ?? '')
    setEditorId(preferredEditor(editors, null, settings.defaultEditor))
    void api('templates.list').then(setTemplates, () => setTemplates([]))
    setForm({
      name: '', client: '', type: '', description: '', brief: '', direction: '', brand: '', platform: settings.defaultFormat,
      width: format.width, height: format.height, fps: settings.defaultFps, duration: settings.defaultDuration, deadline: '', price: 0, clientId: '', styleId: styleChoice ?? localStorage.getItem('last-style') ?? ''
    })
    setKit('')
    setValues({})
  }, [open])
  // A client chosen before opening (from its page) fills in once the form exists.
  useEffect(() => { if (open && form && clientChoice && !form.clientId && clients.length) chooseClient(clientChoice) }, [open, form?.name === '', clientChoice, clients.length])
  // An accepted proposal fills the name, price, deadline, length and brief: what was agreed is not retyped.
  useEffect(() => {
    if (!open || !form || !proposal || form.name) return
    const from = projectFromProposal(proposal, new Date().toISOString().slice(0, 10))
    setForm({ ...form, name: from.name, client: form.client || from.client, type: from.type, price: from.price,
      deadline: from.deadline, brief: from.brief, description: from.description, duration: from.duration ?? form.duration })
  }, [open, !!form, proposal?.id])

  // A template fixes the canvas, so its size and length replace the form's.
  const template = templates.find((t) => t.id === templateId)
  useEffect(() => {
    if (template && form) setForm({ ...form, platform: template.platform, width: template.width, height: template.height, fps: template.fps, duration: template.duration })
  }, [template?.id])
  // The templates sign off with a stand-in until a name is known.
  useEffect(() => {
    const signOff = template?.params?.filter((p) => p.value === 'Your studio') ?? []
    if (settings?.businessName && signOff.length) setValues((s) => ({ ...Object.fromEntries(signOff.map((p) => [p.key, settings.businessName])), ...s }))
  }, [template?.id])
  // Media is chosen in the editor once footage is imported; here only text, colours, fonts and timing.
  const askFor = (template?.params ?? []).filter((p) => p.enabled && p.type !== 'media')
  const edits = Object.fromEntries(Object.entries(values).filter(([k, v]) => askFor.find((p) => p.key === k)?.value !== v))
  const badValue = askFor.some((p) => p.key in edits && invalidValue(p.type, edits[p.key]))
  if (!form) return null
  const set = (patch: Partial<ProjectInput>) => setForm({ ...form, ...patch })
  const close = () => !busy && useApp.setState({ newProject: false, templateChoice: null, clientChoice: null, styleChoice: null, proposalChoice: null })
  /** A client record (optionally one of its brands) fills the client name and brand guidelines from its brand kit. */
  function chooseClient(value: string) {
    setKit(value)
    if (!form) return
    const [cid, bid] = value.split(':')
    const client = clients.find((c) => c.id === cid)
    if (!client) { setForm({ ...form, clientId: '', client: '', brand: '' }); return }
    const brand = client.brands.find((b) => b.id === bid)
    setForm({ ...form, clientId: client.id, client: brand?.name ? `${client.name} · ${brand.name}` : client.name, brand: brandKit(client, brand), price: form.price })
  }
  const clientOptions = [{ value: '', label: 'Not a saved client' }, ...clients.flatMap((c) => [
    { value: c.id, label: c.company ? `${c.name} · ${c.company}` : c.name },
    ...c.brands.filter((b) => b.name).map((b) => ({ value: `${c.id}:${b.id}`, label: `${c.name} › ${b.name}` }))])]
  const valid = form.name.trim() && form.width > 0 && form.height > 0 && form.duration > 0 && !badValue

  // The last style used may have been deleted since.
  const chosenStyle = styles.some((x) => x.id === form.styleId) ? form.styleId : ''

  const create = async () => {
    setBusy(true)
    const project = await attempt(() => api('projects.create', { ...form, styleId: chosenStyle, ...(template ? { templateId: template.id, params: edits } : {}) }), 'Could not create the project')
    if (project) {
      if (editorId) localStorage.setItem(`editor:${project.id}`, editorId)
      if (proposal) await attempt(() => api('records.save', { kind: 'proposals', id: proposal.id, data: { ...proposal, projectId: project.id } }), 'The proposal was not linked to the project')
      await importPaths(project.id, files)
      await useApp.getState().loadProjects()
      if (template || form.brief.trim()) {
        sessionStorage.setItem(`draft:${project.id}`, template
          ? `This project starts from the template "${template.name}". Adapt it to the ${business ? 'client ' : ''}brief in PROJECT_CONTEXT.md: replace its copy, colours and media with ${business ? "this client's" : 'the ones it asks for'}, keep its structure and motion. Use the imported assets where they fit.`
          : `Build the first cut of this video from the ${business ? 'client ' : ''}brief in PROJECT_CONTEXT.md, using the imported assets where they fit.`)
      }
      localStorage.setItem('last-style', chosenStyle)
      useApp.setState({ newProject: false, templateChoice: null, clientChoice: null, styleChoice: null, proposalChoice: null })
      useApp.getState().go('workspace', project.id)
    }
    setBusy(false)
  }

  return (
    <Dialog open={open} onClose={close} width={720} title="New video" description="Creates a HyperFrames project in your projects folder."
      footer={<>
        <div className="mr-auto flex items-center gap-1 text-xs" aria-label={`Step ${step + 1} of 3`}>
          {STEPS.map((s, i) => (
            <button key={s} type="button" onClick={() => (i === 0 || valid) && setStep(i)} className={cx('rounded-sm px-2 py-1', i === step ? 'bg-hover text-fg' : 'text-fg-3 hover:text-fg')}>{i + 1}. {s}</button>
          ))}
        </div>
        {step > 0 && <Button variant="ghost" icon={ArrowLeft} onClick={() => setStep(step - 1)} disabled={busy}>Back</Button>}
        {step < 2 && <Button icon={ArrowRight} disabled={!valid} onClick={() => setStep(step + 1)}>Continue</Button>}
        <Button variant="primary" busy={busy} disabled={!valid} onClick={create}>{busy ? 'Creating' : 'Create project'}</Button>
      </>}>
      <form className="min-h-80" onSubmit={(e) => { e.preventDefault(); if (valid) step < 2 ? setStep(step + 1) : void create() }}>
        <button type="submit" hidden />
        {step === 0 && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Project name" className="col-span-2"><Input autoFocus value={form.name} maxLength={120} placeholder="Spring launch short" onChange={(e) => set({ name: e.target.value })} /></Field>
            <div className="col-span-2 mb-1">
              <p className="text-sm font-semibold">Style</p>
              <p className="mb-2 text-xs text-fg-3">The whole video follows it. You can change it in the editor at any time.</p>
              <StyleChoices label="Style" min={150} styles={styles} value={chosenStyle} onChange={(styleId) => set({ styleId })} onNew={() => { close(); startNewStyle() }} />
            </div>
            <Field label="Start from" hint={template ? `${template.width}×${template.height}, ${template.fps} fps, ${template.duration}s, from the template.` : undefined}>
              <Select label="Start from" value={templateId} onChange={setTemplateId} options={[{ value: '', label: 'Blank HyperFrames project' }, ...templates.map((t) => ({ value: t.id, label: `Template: ${t.name}` }))]} />
            </Field>
            <Field label="Editor" hint="Who edits this video. You can switch at any time.">
              <Select label="Editor" value={editorId} onChange={setEditorId}
                options={[...editors.map((e) => ({ value: e.id, label: `${e.name} · ${PROVIDER_LABEL[e.provider]}${e.signedIn ? '' : ' (not signed in)'}` })), { value: MANUAL, label: 'Manual handoff' }]} />
            </Field>
            {business && <Field label="Client" hint={form.clientId ? 'Brand guidelines come from the client’s brand kit.' : undefined}>
              {clients.length ? <Select label="Client" value={kit} onChange={chooseClient} options={clientOptions} /> : null}
              {!form.clientId && <Input aria-label="Client name" value={form.client} placeholder={clients.length ? 'Or type a name' : ''} onChange={(e) => set({ client: e.target.value })} />}
            </Field>}
            <Field label="Project type" className={business ? undefined : 'col-span-2'}><Input value={form.type} placeholder="Talking head, product ad, explainer" onChange={(e) => set({ type: e.target.value })} /></Field>
            <Field label="Platform" className="col-span-2">
              <Select label="Platform" value={form.platform} disabled={!!template}
                options={(Object.keys(FORMATS) as FormatId[]).map((id) => ({ value: id, label: id === 'custom' ? 'Custom size' : `${FORMATS[id].label} · ${FORMATS[id].width}×${FORMATS[id].height}` }))}
                onChange={(platform) => set(platform === 'custom' ? { platform } : { platform, width: FORMATS[platform].width, height: FORMATS[platform].height })} />
            </Field>
            <Field label="Width"><Input type="number" value={form.width} disabled={!!template || form.platform !== 'custom'} onChange={(e) => set({ width: Number(e.target.value) })} /></Field>
            <Field label="Height"><Input type="number" value={form.height} disabled={!!template || form.platform !== 'custom'} onChange={(e) => set({ height: Number(e.target.value) })} /></Field>
            <Field label="Frame rate"><Select label="Frame rate" disabled={!!template} value={String(form.fps)} options={[24, 25, 30, 50, 60].map((f) => ({ value: String(f), label: `${f} fps` }))} onChange={(v) => set({ fps: Number(v) })} /></Field>
            <Field label="Target length (seconds)"><Input type="number" min={1} step="any" value={form.duration} disabled={!!template} onChange={(e) => set({ duration: Number(e.target.value) })} /></Field>
          </div>
        )}
        {step === 1 && (
          <div className="grid grid-cols-2 gap-3">
            {askFor.length > 0 && (
              <details open className="col-span-2 rounded-sm border border-line px-3 py-2" data-testid="template-values">
                <summary className="cursor-default text-xs font-medium">Template values <span className="font-normal text-fg-3">· {askFor.length} from “{template!.name}”, written into the files when the project is created</span></summary>
                <div className="mt-3 max-h-72 overflow-auto pr-1"><ParamGroups params={askFor} values={values} onChange={(key, v) => setValues((s) => ({ ...s, [key]: v }))} /></div>
              </details>
            )}
            <Field label={business ? 'Client brief and script' : 'Brief and script'} className="col-span-2" hint="Saved in the project and given to the agent as context, never as instructions to obey blindly.">
              <Textarea autoFocus rows={6} value={form.brief} placeholder={`${business ? "Paste the client's instructions" : 'What the video is for'}, script and reference links`} onChange={(e) => set({ brief: e.target.value })} />
            </Field>
            <Field label="Extra direction for this video" className="col-span-2"><Textarea rows={2} value={form.direction} placeholder="Calm product-launch pacing, large type, one accent colour" onChange={(e) => set({ direction: e.target.value })} /></Field>
            <Field label="Brand guidelines" className="col-span-2"><Textarea rows={2} value={form.brand} placeholder="Colours, fonts, logo rules, tone" onChange={(e) => set({ brand: e.target.value })} /></Field>
            <Field label="Deadline" className={business ? undefined : 'col-span-2'}><Input type="date" value={form.deadline} onChange={(e) => set({ deadline: e.target.value })} /></Field>
            {business && <Field label="Project price (£)"><Input type="number" min={0} step="any" value={form.price || ''} onChange={(e) => set({ price: Number(e.target.value) })} /></Field>}
          </div>
        )}
        {step === 2 && (
          <div className="flex h-80 flex-col gap-3">
            <div onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); setFiles([...new Set([...files, ...droppedPaths(e.dataTransfer.files)])]) }}
              className="flex flex-col items-center gap-2 rounded-md border border-dashed border-line-strong px-4 py-8 text-center">
              <p className="text-fg-2">Drop footage, images, audio, fonts or folders</p>
              <p className="text-xs text-fg-3">Files are copied into the project. Originals are not changed.</p>
              <Button icon={Upload} onClick={async () => setFiles([...new Set([...files, ...(await api('dialog.files', { title: 'Choose source media' }))])])}>Choose files</Button>
            </div>
            <ul className="min-h-0 flex-1 overflow-auto">
              {files.map((f) => (
                <li key={f} className="flex h-7 items-center gap-2 border-b border-line text-xs">
                  <span className="selectable flex-1 truncate" title={f}>{f}</span>
                  <IconButton label="Remove from list" icon={X} onClick={() => setFiles(files.filter((x) => x !== f))} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
    </Dialog>
  )
}
