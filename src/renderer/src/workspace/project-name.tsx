import { useState } from 'react'
import type { Project } from '@shared/types'
import { api, attempt, useApp } from '../lib'

/** The video's name in the header. Click it to change it: Enter or clicking away saves, Escape keeps the old one. */
export function ProjectName({ project, title }: { project: Project; title: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const save = async () => {
    const name = draft?.trim()
    setDraft(null)
    if (!name || name === project.name) return
    await attempt(() => api('projects.update', { id: project.id, patch: { name } }), 'Not renamed')
    await useApp.getState().loadProjects()
  }
  const text = 'text-[15px] font-semibold tracking-[-0.01em]'
  return (
    <h1 title={title} className={`-mx-1.5 min-w-0 ${text}`}>
      {draft === null
        ? <button type="button" aria-label={`Rename ${project.name}`} onClick={() => setDraft(project.name)} className="block max-w-full truncate rounded-sm px-1.5 py-0.5 transition-colors duration-100 hover:bg-hover">{project.name}</button>
        : <input autoFocus aria-label="Video name" maxLength={120} value={draft} style={{ width: `${Math.max(8, draft.length + 2)}ch` }}
            onFocus={(e) => e.currentTarget.select()} onChange={(e) => setDraft(e.target.value)} onBlur={() => void save()}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') setDraft(null) }}
            className={`max-w-full rounded-sm bg-field px-1.5 py-0.5 outline-2 outline-accent ${text}`} />}
    </h1>
  )
}
