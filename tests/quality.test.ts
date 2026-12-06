import { readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { AgentEvent } from '@shared/types'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-quality-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))

const { parseReview, reviewedByEditor, decideRound, reviewPrompt } = await import('../src/shared/review')

afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const fixture = (name: string) => JSON.parse(readFileSync(join('tests', 'fixtures', 'hf', name), 'utf8'))

describe('review loop', () => {
  it('reads the contact sheets as project-relative paths', () => {
    const json = fixture('snapshot-review.json')
    const r = parseReview(json, dirname(json.outputDir))
    expect(r.error).toBeNull()
    expect(r.images).toHaveLength(3)
    expect(r.images[0]).toMatch(/^ident-review\/review-beats\.jpg$/)
    expect(r.images[1]).toMatch(/review-seam-01\.jpg$/)
    expect(r.images[2]).toMatch(/review-phone\.jpg$/)
    expect(r.images.some((p) => p.includes('\\'))).toBe(false)
  })

  it('reports a failed or missing snapshot as an error with no images', () => {
    expect(parseReview({ ok: false, error: 'Chrome not found' }, 'X')).toEqual({ images: [], error: 'Chrome not found' })
    const none = parseReview(null, 'X')
    expect(none.images).toEqual([])
    expect(none.error).toBeTruthy()
    expect(parseReview({ ok: true, contactSheets: [] }, 'X').error).toBeTruthy()
  })

  const tool = (summary: string, status: 'ok' | 'error' = 'ok', name = 'Bash'): AgentEvent => ({ t: 'tool', id: summary, name, summary, status })

  it('counts a finished snapshot --review command as the editor reviewing', () => {
    expect(reviewedByEditor([tool('hyperframes snapshot --review')])).toBe(true)
    expect(reviewedByEditor([tool('hyperframes snapshot . --review --json', 'ok', 'PowerShell')])).toBe(true)
    expect(reviewedByEditor([tool('hyperframes snapshot --review', 'error')])).toBe(false)
    expect(reviewedByEditor([tool('hyperframes snapshot --frames 5')])).toBe(false)
    expect(reviewedByEditor([tool('.hyperframes/review-beats.jpg', 'ok', 'Read')])).toBe(false)
  })

  it('sends a round only when the review was missing', () => {
    const base = { agent: 'claude' as const, reviewed: true, enabled: true, images: ['a.jpg'], cancelled: false }
    expect(decideRound(base)).toBe(false)
    expect(decideRound({ ...base, reviewed: false })).toBe(true)
    expect(decideRound({ ...base, agent: 'codex' })).toBe(true)
    expect(decideRound({ ...base, reviewed: false, enabled: false })).toBe(false)
    expect(decideRound({ ...base, reviewed: false, images: [] })).toBe(false)
    expect(decideRound({ ...base, reviewed: false, cancelled: true })).toBe(false)
  })

  it('lists the images for Claude and says they are attached for ChatGPT', () => {
    const claude = reviewPrompt(['a/b.jpg'], 'claude')
    expect(claude).toContain('  - a/b.jpg')
    expect(claude).toContain('If nothing fails, change nothing')
    const codex = reviewPrompt(['a/b.jpg'], 'codex')
    expect(codex).toContain('attached')
    expect(codex).not.toContain('a/b.jpg')
  })
})


describe('settings migration', () => {
  it('keeps saved automation switches and turns the review round on', async () => {
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { Database } = await import('../src/main/db')
    const { SettingsStore } = await import('../src/main/settings')
    const db = new Database(join(mkdtempSync(join(tmpdir(), 'msq-')), 'db.sqlite'))
    db.run('INSERT INTO settings(key, value) VALUES(?, ?)', 'automation', JSON.stringify({ checkAfterEdit: false, draftRender: true, briefFile: true, reminders: true }))
    expect(new SettingsStore(db).get().automation).toEqual({ checkAfterEdit: false, draftRender: true, briefFile: true, reminders: true, reviewRound: true })
  })
})
