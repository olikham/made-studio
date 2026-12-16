import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-run-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))
const { askOn, CannotAsk, claudeRunArgs, codexRunArgs, forCodex, limitFrom, LimitReached, offSwitches } = await import('../src/main/agents/editor-run')
const { codexParser } = await import('../src/main/agents/adapters')
const { Asker } = await import('../src/main/agents/ask')
const { dirs } = await import('../src/main/env')
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const FEATURES = 'shell_tool stable true\nview_image stable true\napps stable true\nold_thing removed false\n'
/** A program that stands in for a CLI: it writes down how it was called, then prints what it was told to. */
function cli(name: 'claude' | 'codex', lines: unknown[], code = 0) {
  mkdirSync(sandbox, { recursive: true })
  const file = join(sandbox, `${name}.js`), seen = join(sandbox, `${name}.json`)
  rmSync(seen, { force: true })
  writeFileSync(file, `
    const fs = require('node:fs'), args = process.argv.slice(2)
    if (args[0] === 'features') { process.stdout.write(${JSON.stringify(FEATURES)}); process.exit(0) }
    let input = ''; process.stdin.on('data', (d) => input += d).on('end', () => {
      fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args, input, cwd: process.cwd() }))
      for (const l of ${JSON.stringify(lines)}) console.log(JSON.stringify(l))
      process.exitCode = ${code}
    })`)
  return { file, seen: () => JSON.parse(readFileSync(seen, 'utf8')) as { args: string[]; input: string; cwd: string }, ran: () => existsSync(seen) }
}
const says = {
  claude: (text: string) => [{ type: 'system', subtype: 'init', session_id: 's', apiKeySource: 'none' }, { type: 'result', subtype: 'success', result: text }],
  codex: (text: string) => [{ type: 'thread.started', thread_id: 't' }, { type: 'item.completed', item: { id: '1', type: 'agent_message', text } }, { type: 'turn.completed', usage: {} }]
}
let rows: Record<string, { id: string; provider: 'claude' | 'codex'; name: string; model: string; effort: string }>
let signedIn: boolean, usage: object, recorded: unknown[], consent: { claude: boolean; codex: boolean }, paths: { claudePath: string; codexPath: string }
const editors = {
  find: (id: string) => rows[id] ?? null, resolve: (id: string) => ({ editor: rows[id], env: {} }), signIn: async () => ({ ok: signedIn }),
  checkUsage: async () => usage, recordUsage: (...x: unknown[]) => { recorded.push(x) }
}
const settings = () => ({ consent, ...paths }) as never
const on = (id: string) => askOn(editors as never, settings(), id)
const options = (o: object = {}) => ({ cwd: sandbox, mode: 'none' as const, onSpawn: () => {}, onTool: () => {}, ...o })
beforeEach(() => {
  rows = { c: { id: 'c', provider: 'claude', name: 'Claude work', model: 'opus', effort: 'high' }, g: { id: 'g', provider: 'codex', name: 'ChatGPT Plus', model: 'gpt', effort: 'low' } }
  signedIn = true; usage = { fiveHour: null, week: null }; recorded = []; consent = { claude: true, codex: true }; paths = { claudePath: '', codexPath: '' }
  mkdirSync(dirs.ask, { recursive: true })
})

describe('asking the editor that was chosen', () => {
  it('runs on either plan, with that editor’s own model and effort', async () => {
    const c = cli('claude', says.claude('From Claude')), g = cli('codex', says.codex('From ChatGPT')); paths = { claudePath: c.file, codexPath: g.file }
    expect(await (await on('c'))('Hello', options())).toBe('From Claude')
    expect(g.ran()).toBe(false); expect(c.seen().args).toEqual(expect.arrayContaining(['--model', 'opus', '--effort', 'high']))
    expect(await (await on('g'))('Hello', options())).toBe('From ChatGPT')
    expect(g.seen().args).toEqual(expect.arrayContaining(['-m', 'gpt', 'model_reasoning_effort="low"']))
  })

  it('says which editor cannot be asked and why, and never uses the other one', async () => {
    const c = cli('claude', says.claude('x')), g = cli('codex', says.codex('x')); paths = { claudePath: c.file, codexPath: g.file }
    await expect(on('gone')).rejects.toThrow(/has been removed/)
    await expect(on('')).rejects.toThrow(/Choose an editor/)
    consent.codex = false; await expect(on('g')).rejects.toThrow(/ChatGPT has not been allowed/)
    consent.codex = true; signedIn = false
    for (const id of ['c', 'g']) { const e = await on(id).catch((x) => x); expect(e).toBeInstanceOf(CannotAsk); expect(e.message).toContain(`${rows[id].name} is not signed in`) }
    expect([c.ran(), g.ran()]).toEqual([false, false])
  })

  it('a spent Claude limit names the editor and when it resets', async () => {
    const resetsAt = Math.round(Date.now() / 1000) + 3600
    paths.claudePath = cli('claude', [{ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 1, resetsAt } } } }, { type: 'result', subtype: 'error', is_error: true, result: 'Stopped' }], 1).file
    const e = await (await on('c'))('Hello', options()).catch((x) => x)
    expect(e).toBeInstanceOf(LimitReached); expect(e.resetsAt).toBe(resetsAt); expect(e.message).toMatch(/^Claude work’s limit is reached/)
    expect(recorded).toHaveLength(1)
  })

  it('a spent ChatGPT limit asks Codex when it resets', async () => {
    const resetsAt = Math.round(Date.now() / 1000) + 7200
    usage = { fiveHour: { used: 1, resetsAt }, week: { used: 0.4, resetsAt: resetsAt + 9000 } }
    paths.codexPath = cli('codex', [{ type: 'turn.failed', error: { message: 'You’ve hit your usage limit.' } }], 1).file
    const e = await (await on('g'))('Hello', options()).catch((x) => x)
    expect(e).toBeInstanceOf(LimitReached); expect(e.resetsAt).toBe(resetsAt); expect(e.message).toMatch(/^ChatGPT Plus’s limit is reached/)
  })

  it('a sign-in that stopped working is not an ordinary failure', async () => {
    paths.codexPath = cli('codex', [{ type: 'turn.failed', error: { message: 'unexpected status 401 Unauthorized' } }], 1).file
    await expect((await on('g'))('Hello', options())).rejects.toBeInstanceOf(CannotAsk)
    paths.codexPath = cli('codex', [{ type: 'turn.failed', error: { message: 'The model broke.' } }], 1).file
    const e = await (await on('g'))('Hello', options()).catch((x) => x)
    expect(e).not.toBeInstanceOf(CannotAsk); expect(e.message).toBe('The model broke.')
  })

  it('stops ChatGPT if it runs a command where it may only look', async () => {
    const command = { type: 'item.started', item: { id: '2', type: 'command_execution', command: 'type secret.txt', status: 'in_progress' } }
    paths.codexPath = cli('codex', [command, ...says.codex('I read it')]).file
    for (const mode of ['look', 'none', 'web']) await expect((await on('g'))('Hello', options({ mode }))).rejects.toThrow(/tried to run a command/)
    expect(await (await on('g'))('Hello', options({ mode: 'build' }))).toBe('I read it')
    // It starts about a dozen programs, which takes a while on a busy computer.
  }, 30_000)
})

describe('what each run may do', () => {
  it('Claude builds in its folder only, looks with Read, and otherwise has no file tools', () => {
    const a = claudeRunArgs({ model: '', effort: '', mode: 'build' })
    for (const part of ['acceptEdits', '--strict-mcp-config', 'WebFetch', 'Bash(hyperframes render *)', 'Bash(hyperframes publish *)']) expect(a).toContain(part)
    // A check leaves a process behind that holds the folder, so the example could not be deleted. The app checks instead.
    expect(a.indexOf('Bash(hyperframes check *)', a.indexOf('--disallowedTools'))).toBeGreaterThan(0)
    expect(a.indexOf('WebFetch')).toBeGreaterThan(a.indexOf('--disallowedTools'))
    const tools = (mode: 'look' | 'none' | 'web') => { const x = claudeRunArgs({ model: '', effort: '', mode }); return x.slice(x.indexOf('--tools')) }
    expect(tools('look')).toEqual(['--tools', 'Read']); expect(tools('none')).toEqual(['--tools', ''])
    expect(tools('web')).toEqual(['--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch', 'WebFetch'])
  })

  it('ChatGPT builds in its folder only, and otherwise has no file tools at all', () => {
    const off = offSwitches(FEATURES), args = (mode: 'look' | 'none' | 'web' | 'build') => codexRunArgs({ model: '', effort: '', mode, dir: 'D', images: ['D/a.jpg'], off, windows: true })
    const sandboxOf = (a: string[]) => a[a.indexOf('--sandbox') + 1]
    for (const mode of ['look', 'none', 'web'] as const) {
      expect(sandboxOf(args(mode))).toBe('read-only')
      expect(args(mode).join(' ')).toContain('--disable shell_tool --disable view_image')
      expect(args(mode)).toContain('--ephemeral')
    }
    expect(sandboxOf(args('build'))).toBe('workspace-write')
    expect(args('build')).not.toContain('shell_tool'); expect(args('build').join(' ')).toContain('--disable apps')
    expect(args('web')[0]).toBe('--search')
    for (const mode of ['look', 'none', 'build'] as const) { expect(args(mode)).not.toContain('--search'); expect(args(mode)).toContain('web_search="disabled"') }
    expect(args('web')).not.toContain('web_search="disabled"')
    for (const mode of ['look', 'build'] as const) expect(args(mode)).toEqual(expect.arrayContaining(['--ignore-user-config', 'approval_policy="never"', '--image=D/a.jpg', '-C', 'D']))
    expect(args('look').at(-1)).toBe('-')
  })

  it('switches off only what this Codex knows, and refuses one whose file tools cannot be switched off', () => {
    expect(offSwitches(FEATURES)).toEqual(['shell_tool', 'view_image', 'apps'])
    expect(() => offSwitches('apps stable true')).toThrow(/Update Codex/)
  })
})

describe('what ChatGPT is given in place of opening files', () => {
  const file = (name: string, text = 'x') => { mkdirSync(join(sandbox, 'study'), { recursive: true }); writeFileSync(join(sandbox, name), text); return name }

  it('pictures are attached in the order it is told, and notes are in the message', () => {
    const a = file('study/a.jpg'), b = file('study/b.jpg'), n = file('study/details.md', 'A cut at 1.2s')
    const r = forCodex('Open study/b.jpg', { cwd: sandbox, mode: 'look', pictures: [b, a], notes: [n] })
    expect(r.images).toEqual([join(sandbox, b), join(sandbox, a)])
    expect(r.prompt).toMatch(/cannot open files/i); expect(r.prompt).toMatch(/1\. study\/b\.jpg\n2\. study\/a\.jpg/)
    expect(r.prompt).toContain('A cut at 1.2s'); expect(r.prompt).toContain('Open study/b.jpg')
  })

  it('leaves out what is missing, and spreads a very long list', () => {
    const many = Array.from({ length: 300 }, (_, i) => file(`study/s${i}.jpg`))
    const r = forCodex('Look', { cwd: sandbox, mode: 'look', pictures: ['study/none.jpg', ...many], notes: ['study/none.md', file('study/long.md', 'y'.repeat(500_000))] })
    expect(r.images.length).toBeLessThanOrEqual(80); expect(r.images[0]).toContain('s0.jpg'); expect(r.images.at(-1)).toMatch(/s29\d\.jpg/)
    expect(r.images.join(' ').length).toBeLessThan(20_000)
    expect(r.prompt.length).toBeLessThan(400_000); expect(r.prompt).toContain('shortened')
  })

  it('a build keeps its own tools, but is told it has no browser', () => {
    const r = forCodex('Build it', { cwd: sandbox, mode: 'build', pictures: [file('study/a.jpg')] })
    expect(r.images).toHaveLength(1); expect(r.prompt).toMatch(/hyperframes snapshot/); expect(r.prompt).toMatch(/hyperframes lint/); expect(r.prompt).not.toMatch(/cannot open files/i)
  })

  it('a plain question is sent as it is', () => { expect(forCodex('Hello', { cwd: sandbox, mode: 'none' })).toEqual({ prompt: 'Hello', images: [] }) })
})

describe('limits and notices', () => {
  it('knows a spent limit from an ordinary failure', () => {
    expect(limitFrom([{ used: 1, resetsAt: 2000 }], 'Claude', 1_000_000)?.resetsAt).toBe(2000)
    expect(limitFrom([{ used: 1, resetsAt: 2000 }, { used: 1.1, resetsAt: 9000 }], 'Claude', 1_000_000)?.resetsAt).toBe(9000)
    expect(limitFrom([{ used: 0.4, resetsAt: 2000 }], 'Claude', 1_000_000)).toBeNull()
    expect(limitFrom([], 'Claude', 0, 'You’ve hit your usage limit')).toMatchObject({ resetsAt: null })
  })

  it('Codex reconnecting is not a failure', () => {
    const p = codexParser(() => {})
    p.line(JSON.stringify({ type: 'error', message: 'Reconnecting... 2/5 (stream closed)' })); expect(p.state.failed).toBe(false)
    p.line(JSON.stringify({ type: 'error', message: 'Stream failed.' })); expect(p.state.failed).toBe(true)
  })
})

describe('questions outside a project', () => {
  it('go to the chosen editor, in an empty folder that is removed afterwards', async () => {
    const c = cli('claude', says.claude(' An answer ')); paths.claudePath = c.file
    const asker = new Asker(() => editors as never, settings)
    expect(await asker.ask('Hi', { editorId: 'c', web: true })).toEqual({ text: 'An answer', editor: 'Claude work' })
    expect(c.seen().args).toContain('WebSearch,WebFetch'); expect(existsSync(c.seen().cwd)).toBe(false)
    await expect(asker.ask('Hi', { editorId: 'gone' })).rejects.toThrow(/has been removed/)
  })
})
