/** Saving a project as a template, or one of its compositions as a component. Used from Library and the editor. */
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { Project } from '@shared/types'
import { api, attempt, useApp } from '../lib'
import { Button, Dialog, Field, Input, Quiet, Select, Switch, Textarea } from '../ui'

export const parseTags = (text: string) => [...new Set(text.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12)

function ProjectSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const projects = useApp((s) => s.projects).filter((p) => p.status !== 'archived')
  return <Field label="Project"><Select label="Project" value={value} onChange={onChange} options={projects.map((p) => ({ value: p.id, label: p.name }))} /></Field>
}

export function SaveTemplateDialog({ open, project, onClose, onSaved }: { open: boolean; project?: Project; onClose: () => void; onSaved?: () => void }) {
  const projects = useApp((s) => s.projects)
  const [projectId, setProjectId] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('')
  const [media, setMedia] = useState(true)
  const [busy, setBusy] = useState(false)
  const source = projects.find((p) => p.id === projectId)
  useEffect(() => {
    if (!open) return
    const start = project ?? projects.find((p) => p.status !== 'archived')
    setProjectId(start?.id ?? ''); setName(start ? `${start.name} template` : ''); setDescription(start?.type ?? ''); setTags(''); setMedia(true); setBusy(false)
  }, [open])
  const save = async () => {
    setBusy(true)
    const id = toast.loading('Saving the template and its poster frame')
    const saved = await attempt(() => api('templates.save', { projectId, name, description, tags: parseTags(tags), includeMedia: media }), 'Template not saved')
    toast.dismiss(id)
    setBusy(false)
    if (!saved) return
    toast.success(`Saved “${saved.name}”`, { description: 'Find it in the Library, under Templates.' })
    onClose(); onSaved?.()
  }
  return (
    <Dialog open={open} onClose={onClose} title="Save as template"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!name.trim() || !source} onClick={save}>Save template</Button></>}>
      <Quiet value={true}><div className="flex flex-col gap-3">
        {!project && <ProjectSelect value={projectId} onChange={setProjectId} />}
        <Field label="Name"><Input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="What it is for"><Textarea rows={2} value={description} maxLength={2000} placeholder="Vertical product teaser with kinetic headline and end card" onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Tags" hint="Separate with commas."><Input value={tags} placeholder="product, vertical, kinetic type" onChange={(e) => setTags(e.target.value)} /></Field>
        <Switch checked={media} onChange={setMedia} label="Include images, audio, fonts and short video" hint="Video files over 100 MB are always left out. Turn off for footage you must not reuse." />
      </div></Quiet>
    </Dialog>
  )
}

export function SaveComponentDialog({ open, project, onClose, onSaved }: { open: boolean; project?: Project; onClose: () => void; onSaved?: () => void }) {
  const projects = useApp((s) => s.projects)
  const [projectId, setProjectId] = useState('')
  const [files, setFiles] = useState<string[] | null>(null)
  const [file, setFile] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setProjectId((project ?? projects.find((p) => p.status !== 'archived'))?.id ?? ''); setDescription(''); setTags(''); setBusy(false) } }, [open])
  useEffect(() => {
    if (!open || !projectId) return
    setFiles(null)
    void attempt(() => api('components.files', { projectId }), 'Could not list compositions').then((list) => {
      setFiles(list ?? [])
      setFile(list?.[0] ?? '')
      setName(list?.[0] ? list[0].split('/').pop()!.replace(/\.html$/, '').replace(/[-_]+/g, ' ') : '')
    })
  }, [open, projectId])
  const save = async () => {
    setBusy(true)
    const saved = await attempt(() => api('components.save', { projectId, file, name, description, tags: parseTags(tags) }), 'Component not saved')
    setBusy(false)
    if (!saved) return
    toast.success(`Saved “${saved.name}”`, { description: saved.assets.length ? `With ${saved.assets.length} referenced ${saved.assets.length === 1 ? 'asset' : 'assets'}.` : undefined })
    onClose(); onSaved?.()
  }
  return (
    <Dialog open={open} onClose={onClose} title="Save a component"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!file || !name.trim()} onClick={save}>Save component</Button></>}>
      <div className="flex flex-col gap-3">
        {!project && <ProjectSelect value={projectId} onChange={setProjectId} />}
        {files?.length === 0 ? <p className="text-xs text-fg-3">Nothing here can be saved yet. Ask the editor to put a scene in a file of its own first, for example “Move the end card into its own file”.</p> : (
          <Field label="Scene"><Select label="Scene" value={file} onChange={setFile} options={(files ?? []).map((f) => ({ value: f, label: f }))} disabled={!files} /></Field>
        )}
        <Field label="Name"><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="What it is for"><Textarea rows={2} value={description} maxLength={2000} placeholder="Logo end card with tagline, 3 seconds" onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Tags" hint="Separate with commas."><Input value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
      </div>
    </Dialog>
  )
}
