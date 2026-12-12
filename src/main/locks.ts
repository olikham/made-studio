import type { ProjectDetail } from '@shared/types'

type Kind = NonNullable<ProjectDetail['busy']>
const MESSAGES: Record<Kind, string> = {
  agent: 'An agent is editing this project. Wait for it to finish or stop it.',
  render: 'This project is rendering. Wait for the render or cancel it.',
  checkpoint: 'A checkpoint is being restored. Try again in a moment.'
}

/** One writer per project. */
export class Locks {
  private held = new Map<string, Kind>()
  constructor(private changed: (projectId: string, busy: Kind | null) => void = () => {}) {}
  get(projectId: string): Kind | null { return this.held.get(projectId) ?? null }
  /** Whether any project is being edited, rendered or restored. */
  any(): boolean { return this.held.size > 0 }
  acquire(projectId: string, kind: Kind): () => void {
    const current = this.held.get(projectId)
    if (current) throw new Error(MESSAGES[current])
    this.held.set(projectId, kind)
    this.changed(projectId, kind)
    let released = false
    return () => {
      if (released) return
      released = true
      this.held.delete(projectId)
      this.changed(projectId, null)
    }
  }
}
