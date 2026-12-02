import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-usage-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const { readClaudeLimits, readCodexLimits, readLimitsEvent, claudeCheckArgs, planLabel } = await import('../src/main/agents/usage')
const { claudeParser } = await import('../src/main/agents/adapters')
const { Database } = await import('../src/main/db')
const { Editors } = await import('../src/main/agents/editors')
const { mkdirSync } = await import('node:fs')

// Shapes copied from Claude Code 2.1.317 and Codex 0.163.0.
const claudeLine = JSON.stringify({
  type: 'rate_limit_event',
  rate_limit_info: {
    status: 'allowed', resetsAt: 1796250000, rateLimitType: 'five_hour',
    unifiedWindows: { five_hour: { utilization: 0.15, resetsAt: 1796250000, status: 'allowed' }, seven_day: { utilization: 0.29, resetsAt: 1796248800, status: 'allowed' } }
  }
})
const codexResult = {
  rateLimits: {
    limitId: 'codex', planType: 'plus',
    primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: 1796259063 },
    secondary: { usedPercent: 7, windowDurationMins: 10080, resetsAt: 1796845863 }
  }
}

describe('reading plan limits', () => {
  it('reads both windows from Claude Code’s rate_limit_event', () => {
    expect(readClaudeLimits(claudeLine)).toEqual({
      fiveHour: { used: 0.15, resetsAt: 1796250000 }, week: { used: 0.29, resetsAt: 1796248800 }
    })
    expect(readClaudeLimits('{"type":"assistant"}')).toBeNull()
    expect(readClaudeLimits('not json')).toBeNull()
  })

  it('matches Codex windows by length, not position, and converts percent', () => {
    const swapped = { rateLimits: { ...codexResult.rateLimits, primary: codexResult.rateLimits.secondary, secondary: codexResult.rateLimits.primary } }
    for (const result of [codexResult, swapped]) {
      expect(readCodexLimits(result)).toEqual({
        fiveHour: { used: 0.42, resetsAt: 1796259063 }, week: { used: 0.07, resetsAt: 1796845863 }, plan: 'plus'
      })
    }
    expect(readCodexLimits({})).toEqual({ fiveHour: null, week: null, plan: null })
    expect(planLabel('plus')).toBe('Plus')
  })

  it('reads stored limits events, old (labels only) and new (keyed)', () => {
    const events: { t: string; windows?: { key?: string; label: string; used: number; resetsAt: number }[] }[] = []
    claudeParser((e) => events.push(e as never)).line(claudeLine)
    const keyed = events.find((e) => e.t === 'limits')!.windows!
    expect(keyed.map((w) => w.key)).toEqual(['five_hour', 'seven_day'])
    const old = keyed.map(({ key: _, ...w }) => w)
    for (const w of [keyed, old]) expect(readLimitsEvent(w).fiveHour).toEqual({ used: 0.15, resetsAt: 1796250000 })
  })

  it('the Claude check is one tiny prompt with no tools, no session and no user settings', () => {
    const args = claudeCheckArgs()
    expect(args).toEqual(expect.arrayContaining(['--model', 'haiku', '--max-turns', '1', '--no-session-persistence', '--strict-mcp-config']))
    expect(args[args.indexOf('--tools') + 1]).toBe('')
  })
})

describe('stored usage per editor', () => {
  mkdirSync(join(sandbox, 'data'), { recursive: true })
  const db = new Database(join(sandbox, 'data', 'usage.db'))
  db.sql.exec('PRAGMA foreign_keys = OFF')
  const sent: string[] = []
  const editors = new Editors(db, { get: () => ({}) } as never, (e) => sent.push(e.type), () => new Map())
  const add = (id: string) => db.run('INSERT INTO editors(id,provider,name,managed,model,effort,role,createdAt) VALUES(?,?,?,?,?,?,?,?)', id, 'claude', id, 1, 'sonnet', 'high', 'editor', '2026-12-01T00:00:00Z')

  it('starts empty, then reads back the last edit’s limits from history', () => {
    add('a')
    expect(editors.usage('a').checkedAt).toBeNull()
    db.run('INSERT INTO sessions(id,projectId,agent,editorId,model,effort,role,prompt,status,startedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      's1', 'p', 'claude', 'a', 'sonnet', 'high', 'editor', 'x', 'completed', '2026-12-02T10:00:00Z')
    db.run('INSERT INTO events(sessionId, data) VALUES(?, ?)', 's1', JSON.stringify({ t: 'limits', windows: [{ label: '5-hour', used: 0.5, resetsAt: 1796250000 }, { label: 'Weekly', used: 0.9, resetsAt: 1796848800 }] }))
    expect(editors.usage('a')).toMatchObject({ fiveHour: { used: 0.5 }, week: { used: 0.9 }, checkedAt: '2026-12-02T10:00:00Z', source: 'edit' })
  })

  it('records new figures, keeps fields it was not given, and tells the app', () => {
    add('b')
    editors.recordUsage('b', { fiveHour: { used: 0.2, resetsAt: 1 }, week: { used: 0.3, resetsAt: 2 }, plan: 'Max', account: 'b@example.com' }, 'check')
    const next = editors.recordUsage('b', { fiveHour: { used: 0.25, resetsAt: 1 } }, 'edit')
    expect(next).toMatchObject({ fiveHour: { used: 0.25 }, week: { used: 0.3 }, plan: 'Max', account: 'b@example.com', source: 'edit' })
    expect(editors.usage('b')).toEqual(next)
    expect(sent).toContain('editors-changed')
  })

  it('ignores limits for an editor that was removed', () => {
    expect(editors.recordUsage('gone', { fiveHour: { used: 1, resetsAt: 1 } }, 'edit').checkedAt).toBeNull()
  })

  afterAll(() => db.sql.close())
})

describe('reset wording', async () => {
  const { resetText } = await import('../src/shared/limits')
  const now = 1_796_000_000_000
  const at = (minutes: number) => now / 1000 + minutes * 60
  it('counts down in hours and minutes without ever showing 60m', () => {
    expect(resetText(at(42), now)).toBe('Resets in 42m')
    expect(resetText(at(299.9), now)).toBe('Resets in 5h')
    expect(resetText(at(143), now)).toBe('Resets in 2h 23m')
    expect(resetText(at(-1), now)).toBe('Has reset since this was read')
    expect(resetText(null, now)).toBe('Reset time unknown')
    expect(resetText(at(3 * 24 * 60), now)).toMatch(/^Resets \w{3} \d\d:\d\d$/)
  })
})
