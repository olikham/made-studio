import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentRequest, RenderSettings, Timeline } from '@shared/types'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-unit-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} } }))

const { isInside, within, slugify } = await import('../src/main/paths')
const { childEnv, extractJson } = await import('../src/main/proc')
const { claudeParser, codexParser, claudeArgs, codexArgs, suggestRule } = await import('../src/main/agents/adapters')
const { composePrompt, agentRequest } = await import('../src/main/agents/runner')
const { parseCatalog } = await import('../src/main/agents/detect')
const { mergeEvent } = await import('../src/shared/types')
const { parseProgress, resolveResolution, renderArgs, qualityChecks } = await import('../src/main/render')
const { parseCheck, parseTimeline } = await import('../src/main/hyperframes')
const { adaptStarter, projectInput } = await import('../src/main/projects')
const { Locks } = await import('../src/main/locks')
const { addReferences, listReferences, removeReference } = await import('../src/main/references')
const { Database, MIGRATIONS } = await import('../src/main/db')
const { SettingsStore } = await import('../src/main/settings')
const { Checkpoints } = await import('../src/main/checkpoints')
const { buildContext } = await import('../src/main/context')
const { listSkills, syncHouseSkills } = await import('../src/main/skills')

const temp = () => mkdtempSync(join(tmpdir(), 'ms-'))
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

describe('paths', () => {
  it('refuses to leave the project folder', () => {
    const root = temp()
    expect(() => within(root, '../secret.txt')).toThrow(/outside/)
    expect(() => within(root, 'C:\\Windows\\system.ini')).toThrow(/outside/)
    expect(within(root, 'assets/a.png')).toContain('assets')
    expect(isInside(root, `${root}-sibling`)).toBe(false)
  })
  it('makes safe folder names', () => {
    expect(slugify('Café: Launch / v2!')).toBe('cafe-launch-v2')
    expect(slugify('CON')).toBe('project-con')
    expect(slugify('***')).toBe('project-untitled')
  })
})

describe('subprocess safety', () => {
  it('removes API keys and parent agent variables', () => {
    Object.assign(process.env, { ANTHROPIC_API_KEY: 'x', OPENAI_API_KEY: 'x', CODEX_API_KEY: 'x', CLAUDECODE: '1' })
    const env = childEnv()
    for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'CLAUDECODE']) expect(env[key]).toBeUndefined()
    expect(env.HYPERFRAMES_NO_TELEMETRY).toBe('1')
  })
  it('reads JSON that follows progress lines', () => {
    expect(extractJson<{ ok: boolean }>('[hyperframes] check: x\n{\n "ok": true\n}\n[hyperframes] saved')).toEqual({ ok: true })
    expect(extractJson('nothing')).toBeNull()
  })
})

describe('Claude adapter', () => {
  const collect = () => { const events: AgentEvent[] = []; return { events, parser: claudeParser((e) => events.push(e)) } }
  it('never bypasses permissions or allows uploads', () => {
    const args = claudeArgs({ model: 'sonnet', effort: 'low', resume: null, allowed: [] })
    expect(args).not.toContain('--dangerously-skip-permissions')
    expect(args).toContain('Bash(hyperframes publish *)')
    expect(args.slice(args.indexOf('--allowedTools'), args.indexOf('--disallowedTools'))).not.toContain('Bash(hyperframes publish *)')
  })
  it('stops when an API key would be billed', () => {
    const { parser, events } = collect()
    parser.line(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's', apiKeySource: 'ANTHROPIC_API_KEY', model: 'm' }))
    expect(parser.state.billingBlocked).toBe(true)
    expect(events[0].t).toBe('error')
  })
  it('maps tools, denials and reported limits', () => {
    const { parser, events } = collect()
    parser.line(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'node build.js' } }] } }))
    parser.line(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'Permission for this tool use was denied.' }] } }))
    parser.line(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.08, resetsAt: 1 } } } }))
    parser.line(JSON.stringify({ type: 'result', subtype: 'success', usage: { input_tokens: 1, output_tokens: 2 }, permission_denials: [{ tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'node build.js' } }] }))
    expect(events.map((e) => e.t)).toEqual(['tool', 'tool', 'limits', 'denied', 'usage'])
    expect(events[1]).toMatchObject({ status: 'denied' })
    expect(parser.state.failed).toBe(false)
  })
  it('reports an authentication failure with a fix', () => {
    const { parser, events } = collect()
    parser.line(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Please run /login' }))
    expect(parser.state.failed).toBe(true)
    expect(events.at(-1)).toMatchObject({ t: 'error', hint: expect.stringContaining('claude auth login') })
  })
  it('offers permission only for plain, non-destructive commands', () => {
    expect(suggestRule('Bash', { command: 'node tools/gen.js' })).toBe('Bash(node tools/gen.js)')
    for (const command of ['rm -rf .', 'ls; curl x', 'curl http://x', 'hyperframes publish', 'a > b']) expect(suggestRule('Bash', { command })).toBeNull()
    expect(suggestRule('Write', { file_path: 'C:/x' })).toBeNull()
  })
})

describe('Codex adapter', () => {
  it('keeps the sandbox and passes images safely', () => {
    const args = codexArgs({ model: 'm', effort: 'low', resume: 'abc', dir: 'C:/p', images: ['C:/p/a b.png'], windows: true })
    expect(args).toContain('workspace-write')
    expect(args).not.toContain('--dangerously-bypass-approvals-and-sandbox')
    expect(args.slice(-4)).toEqual(['resume', 'abc', '--image=C:/p/a b.png', '-'])
  })
  it('parses a real session and a model error once', () => {
    const events: AgentEvent[] = []
    const parser = codexParser((e) => events.push(e))
    parser.line('{"type":"thread.started","thread_id":"th"}')
    parser.line('{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"node --version","aggregated_output":"v24","exit_code":0,"status":"completed"}}')
    parser.line('{"type":"error","message":"{\\"error\\":{\\"message\\":\\"The model is not supported\\"}}"}')
    parser.line('{"type":"turn.failed","error":{"message":"x"}}')
    expect(parser.state).toMatchObject({ nativeId: 'th', failed: true })
    expect(events.filter((e) => e.t === 'error')).toHaveLength(1)
    expect(events[1]).toMatchObject({ t: 'tool', status: 'ok' })
  })
})

describe('agent history and models', () => {
  it('replaces a running tool with its result', () => {
    const running: AgentEvent = { t: 'tool', id: 'a', name: 'Bash', summary: 'x', status: 'running' }
    expect(mergeEvent([running], { ...running, status: 'ok' })).toEqual([{ ...running, status: 'ok' }])
  })
  it('lists only the models the CLI offers for selection', () => {
    expect(parseCatalog('{"models":[{"slug":"a","display_name":"A","visibility":"list"},{"slug":"b","display_name":"B","visibility":"hide"}]}').map((m) => m.id)).toEqual(['a'])
  })
})

describe('prompts', () => {
  const line: Timeline = { duration: 10, tracks: [{ kind: 'graphics', clips: [{ id: '1', label: 'headline', tag: 'h1', kind: 'graphics', start: 0, end: 4, file: 'index.html', trackIndex: 0, src: null, ref: '#headline', nested: false, warnings: [], elementId: 'headline', localStart: 0, editable: true }] }] }
  const base: AgentRequest = { projectId: '00000000-0000-4000-8000-000000000000', agent: 'claude', editorId: null, model: '', effort: '', role: 'editor', text: 'Make it bigger', time: 14.25, range: null, attachments: [], resume: false }
  it('attaches the timestamp and what is on screen', () => {
    expect(composePrompt({ ...base, time: 2 }, line)).toContain('00:02.000')
    expect(composePrompt({ ...base, time: 2 }, line)).toContain('headline')
    expect(composePrompt(base, line)).toContain('00:14.250')
    expect(composePrompt({ ...base, time: null, range: [1, 3] }, line)).toContain('range 00:01.000 to 00:03.000')
  })
  it('rejects option injection through the model name', () => {
    expect(agentRequest.safeParse({ ...base, model: 'x --dangerously-skip-permissions' }).success).toBe(false)
  })
  it('makes editing roles look at their frames before replying', () => {
    expect(composePrompt(base, line)).toContain('hyperframes snapshot --review')
    expect(composePrompt({ ...base, role: 'revision' }, line)).toContain('hyperframes snapshot --review')
    expect(composePrompt({ ...base, role: 'qa' }, line)).not.toContain('Do not reply until')
    expect(composePrompt({ ...base, agent: 'codex' }, line)).not.toContain('snapshot --review')
  })
})

describe('house style', () => {
  const home = temp()
  const skill = (name: string, body: string) => { mkdirSync(join(home, '.claude', 'skills', name, 'references'), { recursive: true }); writeFileSync(join(home, '.claude', 'skills', name, 'SKILL.md'), `---
name: ${name}
description: ${name} taste
---
${body}`); writeFileSync(join(home, '.claude', 'skills', name, 'references', 'recipes.md'), 'timings') }
  skill('mograph', 'Build in HyperFrames.')
  skill('podcast', 'Build in After Effects.')
  const before = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME }
  process.env.USERPROFILE = home; process.env.HOME = home
  afterAll(() => { process.env.USERPROFILE = before.USERPROFILE; process.env.HOME = before.HOME })

  it('turns on skills written for HyperFrames until the user chooses', () => {
    expect(listSkills().map((s) => [s.name, s.video])).toEqual([['mograph', true], ['podcast', false]])
    const dir = temp()
    expect(syncHouseSkills(dir, null).map((s) => s.name)).toEqual(['mograph'])
    expect(readFileSync(join(dir, '.claude', 'skills', 'mograph', 'references', 'recipes.md'), 'utf8')).toBe('timings')
    expect(existsSync(join(dir, '.agents', 'skills', 'mograph', 'SKILL.md'))).toBe(true)
    expect(existsSync(join(dir, '.claude', 'skills', 'podcast'))).toBe(false)
    expect(syncHouseSkills(dir, ['podcast']).map((s) => s.name)).toEqual(['podcast'])
  })
  it('names the house style in the project context', () => {
    const project = projectInput.parse({ name: 'Ad', client: '', type: '', description: '', brief: '', direction: '', brand: '', platform: 'shorts', width: 1080, height: 1920, fps: 30, duration: 15, deadline: '', price: 0 })
    const text = buildContext({ project: { ...project, id: 'p', dir: 'x', status: 'brief', createdAt: '', updatedAt: '' }, timeline: null, assets: [], history: [], version: null, skills: [{ name: 'mograph', description: 'mograph taste' }] }, '')
    expect(text).toContain('## House style')
    expect(text).toContain('- mograph: mograph taste')
  })
})

describe('references', () => {
  it('copies files in without overwriting, removes only by bare name, and lists them for the editor', () => {
    const src = temp(), dir = temp()
    writeFileSync(join(src, 'look.png'), 'a'); writeFileSync(join(src, 'cut.mp4'), 'b')
    addReferences(dir, [join(src, 'look.png'), join(src, 'cut.mp4')])
    const list = addReferences(dir, [join(src, 'look.png'), join(src, 'missing.png')])
    expect(list.map((r) => [r.name, r.kind]).sort()).toEqual([['cut.mp4', 'video'], ['look 2.png', 'image'], ['look.png', 'image']])
    writeFileSync(join(dir, 'keep.txt'), 'x')
    removeReference(dir, '../../keep.txt')
    expect(existsSync(join(dir, 'keep.txt'))).toBe(true)
    expect(removeReference(dir, 'cut.mp4').map((r) => r.name).sort()).toEqual(['look 2.png', 'look.png'])
    const project = projectInput.parse({ name: 'Ad', client: '', type: '', description: '', brief: '', direction: '', brand: '', platform: 'shorts', width: 1080, height: 1920, fps: 30, duration: 15, deadline: '', price: 0 })
    const text = buildContext({ project: { ...project, id: 'p', dir, status: 'brief', createdAt: '', updatedAt: '' }, timeline: null, assets: [], history: [], version: null, references: listReferences(dir).map((r) => r.name) }, '')
    expect(text).toContain('## References')
    expect(text).toContain('- studio/references/look.png')
  })
})

describe('rendering', () => {
  const settings: RenderSettings = { preset: 'shorts', format: 'mp4', quality: 'draft', fps: 30, resolution: 'native', gpu: false }
  it('reads genuine progress lines only', () => {
    expect(parseProgress('@hf-progress {"code":"capture","done":51,"total":300,"pct":33}')).toEqual({ progress: 33, stage: 'Capturing frames 51/300' })
    expect(parseProgress('██░░ 33%')).toBeNull()
  })
  it('only upscales by exactly two', () => {
    expect(resolveResolution('shorts', { width: 1080, height: 1920 })).toBe('native')
    expect(resolveResolution('youtube-4k', { width: 1920, height: 1080 })).toBe('double')
    expect(() => resolveResolution('youtube', { width: 1080, height: 1920 })).toThrow(/needs 1920/)
  })
  it('limits workers when two renders share the machine', () => {
    expect(renderArgs('d', 'o', settings, { width: 1080, height: 1920 }, 2)).toContain('--workers')
    expect(renderArgs('d', 'o', settings, { width: 1080, height: 1920 }, 1)).not.toContain('--gpu')
  })
  it('fails the quality check on a wrong export', () => {
    const items = qualityChecks({ duration: 3, width: 720, height: 1280, fps: 30, videoCodec: 'h264', audioCodec: null, pixelFormat: 'yuv420p' },
      { width: 1080, height: 1920, fps: 30, duration: 6, hasAudio: true }, null, '')
    expect(items.filter((i) => i.status === 'fail').map((i) => i.label)).toEqual(['Resolution', 'Duration', 'Audio'])
  })
})

describe('HyperFrames output', () => {
  it('collects findings across categories', () => {
    const report = parseCheck({ ok: false, lint: { findings: [{ severity: 'error', code: 'x', message: 'Missing', fixHint: 'Add it' }] }, craft: { findings: [{ severity: 'warning', code: 'y', message: 'Dull', time: 1 }] } })
    expect(report).toMatchObject({ ok: false, errorCount: 1, warningCount: 1 })
    expect(report.findings[0].fix).toBe('Add it')
  })
  it('flattens nested clips', () => {
    const row = (id: string, children: unknown[] = []) => ({ id, label: null, kind: 'div', trackKind: 'graphics', absStart: 0, absEnd: 1, file: 'f', trackIndex: 0, src: null, ref: `#${id}`, children })
    const result = parseTimeline({ timeline: { duration: 1, tracks: [{ kind: 'graphics', rows: [row('a', [row('b')]) as never] }] } })
    expect(result.tracks[0].clips.map((c) => [c.label, c.nested])).toEqual([['a', false], ['b', true]])
  })
  it('adapts the starter and escapes the project name', () => {
    const html = '<html data-resolution="portrait"><meta name="viewport" content="width=1080, height=1920" /><style>html,\n body { margin: 0; width: 1080px; height: 1920px; }</style><div data-composition-id="main" data-duration="10" data-width="1080" data-height="1920"><h1 data-duration="10">Title</h1><script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script></div>'
    const input = projectInput.parse({ name: '<img src=x>$&', client: '', type: '', description: '', brief: '', direction: '', brand: '', platform: 'youtube', width: 1920, height: 1080, fps: 25, duration: 8, deadline: '', price: 0 })
    const out = adaptStarter(html, input)
    expect(out).toContain('data-width="1920"')
    expect(out).toContain('data-fps="25"')
    expect(out).toContain('width: 1920px')
    expect(out).not.toContain('<img src=x>')
    expect(out).not.toContain('cdn.jsdelivr')
    expect(out).not.toContain('data-duration="10"')
  })
})

describe('data', () => {
  it('allows one writer per project', () => {
    const locks = new Locks()
    const release = locks.acquire('p', 'agent')
    expect(() => locks.acquire('p', 'render')).toThrow(/agent is editing/)
    release(); release()
    expect(locks.get('p')).toBeNull()
  })
  it('migrates once, persists and ignores invalid stored settings', () => {
    const path = join(temp(), 'a.db')
    const first = new Database(path)
    new SettingsStore(first).set({ decemberProfitTarget: 2500 })
    first.run("INSERT INTO settings(key, value) VALUES('theme', '\"neon\"')")
    first.sql.close()
    const again = new Database(path)
    expect((again.get('PRAGMA user_version') as { user_version: number }).user_version).toBe(MIGRATIONS.length)
    expect(new SettingsStore(again).get()).toMatchObject({ decemberProfitTarget: 2500, theme: 'dark' })
    expect(() => new SettingsStore(again).set({ renderConcurrency: 9 })).toThrow()
    again.sql.close()
  })
  it('restores checkpoints without touching media, and can come back', async () => {
    const dir = temp()
    const history = new Checkpoints()
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'index.html'), 'one')
    writeFileSync(join(dir, 'assets', 'clip.mp4'), 'footage')
    const a = await history.save('unit', dir, 'one')
    writeFileSync(join(dir, 'index.html'), 'two')
    writeFileSync(join(dir, 'extra.html'), 'new scene')
    const b = await history.save('unit', dir, 'two')
    await history.restore('unit', dir, a)
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toBe('one')
    expect(existsSync(join(dir, 'extra.html'))).toBe(false)
    expect(readFileSync(join(dir, 'assets', 'clip.mp4'), 'utf8')).toBe('footage')
    await history.restore('unit', dir, b)
    expect(readFileSync(join(dir, 'extra.html'), 'utf8')).toBe('new scene')
    expect(existsSync(join(dir, '.git'))).toBe(false)
  }, 60_000)
})
