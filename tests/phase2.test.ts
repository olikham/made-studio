import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { AgentRequest, QaState, StudioEvent } from '@shared/types'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-p2-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))

const { childEnv } = await import('../src/main/proc')
const { homeEnv, readSignInUrl, Editors } = await import('../src/main/agents/editors')
const { codexSignIn, readChatGptUrl } = await import('../src/main/agents/codex-signin')
const { readBrowsers } = await import('../src/main/browsers')
const { readClaudeStatus, readCodexStatus } = await import('../src/main/agents/detect')
const { composePrompt, agentRequest } = await import('../src/main/agents/runner')
const { parseStoryboard, serializeStoryboard, parseQa, setQaDone, appendQa, parseSeconds, qaBlockers, blankScene } = await import('../src/shared/formats')
const { templateKeeps, referencedAssets, compositionMeta } = await import('../src/main/library')
const { usage, compositionText } = await import('../src/main/assets')
const { Database, MIGRATIONS } = await import('../src/main/db')
const { SettingsStore } = await import('../src/main/settings')
const { dirs } = await import('../src/main/env')

const temp = () => mkdtempSync(join(tmpdir(), 'ms2-'))
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

describe('editors: separate sign-ins', () => {
  it('points each CLI at its own sign-in folder', () => {
    expect(homeEnv('claude', 'E:\\data\\editors\\a')).toEqual({ CLAUDE_CONFIG_DIR: 'E:\\data\\editors\\a' })
    expect(homeEnv('codex', 'E:\\data\\editors\\b')).toEqual({ CODEX_HOME: 'E:\\data\\editors\\b' })
    expect(homeEnv('claude', null)).toEqual({})
  })
  it('never inherits a sign-in folder from the parent, only the one asked for', () => {
    Object.assign(process.env, { CLAUDE_CONFIG_DIR: 'C:\\parent', CODEX_HOME: 'C:\\parent-codex' })
    expect(childEnv().CLAUDE_CONFIG_DIR).toBeUndefined()
    expect(childEnv(homeEnv('claude', 'E:\\mine')).CLAUDE_CONFIG_DIR).toBe('E:\\mine')
    delete process.env.CLAUDE_CONFIG_DIR
    delete process.env.CODEX_HOME
  })
  it('opens only official sign-in links handed over by Claude Code', () => {
    const link = 'https://claude.com/cai/oauth/authorize?code=true&client_id=x&redirect_uri=http%3A%2F%2Flocalhost%3A62168%2Fcallback&state=y'
    expect(readSignInUrl(`"${link}" \r\n`)).toBe(link)
    expect(readSignInUrl('"https://evil.example/claude.com"')).toBeNull()
    expect(readSignInUrl('http://claude.com/insecure')).toBeNull()
    expect(readSignInUrl('not a url')).toBeNull()
  })
  it('opens only ChatGPT’s own sign-in links', () => {
    expect(readChatGptUrl('https://auth.openai.com/oauth/authorize?state=x')).toBe('https://auth.openai.com/oauth/authorize?state=x')
    for (const bad of ['http://auth.openai.com/', 'https://auth.openai.com.evil.example/', 'file:///c:/x.exe', undefined]) expect(readChatGptUrl(bad)).toBeNull()
  })
  it('follows a ChatGPT browser sign-in to the end', async () => {
    const dir = temp()
    const fake = (completed: object) => {
      const file = join(dir, `codex-${Math.random()}.mjs`)
      writeFileSync(file, `import { createInterface } from 'node:readline'
const send = (m) => console.log(JSON.stringify(m))
createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === 1) send({ id: 1, result: {} })
  if (m.id === 2) {
    send({ id: 2, result: { type: m.params.type, authUrl: 'https://auth.openai.com/oauth/authorize' } })
    setTimeout(() => send({ method: 'account/login/completed', params: ${JSON.stringify(completed)} }), 50)
  }
})`)
      return { file: process.execPath, prefix: [file] }
    }
    mkdirSync(dirs.temp, { recursive: true })
    const opened: string[] = []
    const open = async (url: string) => { opened.push(url) }
    await codexSignIn(fake({ success: true, error: null }), {}, () => {}, open)
    expect(opened).toEqual(['https://auth.openai.com/oauth/authorize'])
    await expect(codexSignIn(fake({ success: false, error: 'Access denied' }), {}, () => {}, open)).rejects.toThrow('Access denied')
    await expect(codexSignIn(fake({ success: true }), {}, () => {}, async () => { throw new Error('Edge could not be opened.') })).rejects.toThrow('Edge could not be opened.')
  })
  it('lists installed browsers, the default one first', () => {
    const machine = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet'
    const user = 'HKEY_CURRENT_USER\\SOFTWARE\\Clients\\StartMenuInternet'
    const entry = (root: string, key: string, name: string, command: string, prog: string, urls = 'URLAssociations') => [
      `${root}\\${key}`, `    (Default)    REG_SZ    ${name}`, '',
      `${root}\\${key}\\Capabilities\\${urls}`, `    https    REG_SZ    ${prog}`, '',
      `${root}\\${key}\\shell\\open\\command`, `    (Default)    REG_SZ    ${command}`, ''].join('\r\n')
    const clients = [
      `${machine}\r\n    (Default)    REG_SZ    IEXPLORE.EXE\r\n`,
      entry(machine, 'IEXPLORE.EXE', 'Internet Explorer', 'C:\\Program Files\\Internet Explorer\\iexplore.exe', 'IE'),
      entry(machine, 'Microsoft Edge', 'Microsoft Edge', '"C:\\Edge\\msedge.exe"', 'MSEdgeHTM'),
      entry(machine, 'Gone', 'Gone', '"C:\\gone.exe"', 'Gone'),
      entry(user, 'Opera GXStable', 'Opera GX Stable', '"C:\\Opera GX\\opera.exe"', 'Opera GXStable', 'UrlAssociations')
    ].join('\r\n')
    const choice = (id: string) => `HKEY_CURRENT_USER\\x\\UserChoice\r\n    ProgId    REG_SZ    ${id}\r\n`
    const exists = (file: string) => !file.includes('gone')
    expect(readBrowsers(clients, choice('Opera GXStable'), exists)).toEqual([
      { id: 'Opera GXStable', name: 'Opera GX', isDefault: true, file: 'C:\\Opera GX\\opera.exe' },
      { id: 'Microsoft Edge', name: 'Microsoft Edge', isDefault: false, file: 'C:\\Edge\\msedge.exe' }
    ])
    expect(readBrowsers(clients, choice('Unknown'), exists).map((b) => b.name)).toEqual(['Default browser', 'Microsoft Edge', 'Opera GX'])
    expect(readBrowsers('', '', exists).map((b) => b.id)).toEqual(['default'])
  })
  it('reads sign-in status and refuses pay-per-use sign-ins', () => {
    expect(readClaudeStatus('{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"pro","email":"a@b.c"}')).toEqual({ ok: true, detail: 'Claude Pro', account: 'a@b.c' })
    expect(readClaudeStatus('{"loggedIn":true,"authMethod":"console"}').ok).toBe(false)
    expect(readClaudeStatus('{"loggedIn":false,"authMethod":"none"}')).toMatchObject({ ok: false, detail: 'Not signed in' })
    expect(readCodexStatus('Logged in using ChatGPT').ok).toBe(true)
    expect(readCodexStatus('Logged in using an API key').ok).toBe(false)
    expect(readCodexStatus('Not logged in').ok).toBe(false)
  })
  it('stores any number of editors, one folder each, and removes them cleanly', async () => {
    const db = new Database(join(temp(), 'e.db'))
    const events: StudioEvent[] = []
    const editors = new Editors(db, new SettingsStore(db), (e) => events.push(e), () => new Map())
    const a = await editors.create({ provider: 'claude', name: 'Claude work', managed: true })
    const b = await editors.create({ provider: 'claude', name: 'Claude personal', managed: true })
    const c = await editors.create({ provider: 'codex', name: 'ChatGPT Plus', managed: true })
    const homes = [a, b, c].map((e) => editors.resolve(e.id).env)
    expect(new Set(homes.map((h) => Object.values(h)[0])).size).toBe(3)
    expect(homes[2]).toHaveProperty('CODEX_HOME')
    await editors.create({ provider: 'codex', name: 'This computer', managed: false })
    await expect(editors.create({ provider: 'codex', name: 'Again', managed: false })).rejects.toThrow(/already uses/)
    await expect(editors.create({ provider: 'claude', name: '', managed: true })).rejects.toThrow()
    const renamed = await editors.update(a.id, { name: 'Studio Claude', model: 'opus', role: 'motion' })
    expect(renamed).toMatchObject({ name: 'Studio Claude', model: 'opus', role: 'motion' })
    await expect(editors.update(a.id, { model: '--dangerous flag' })).rejects.toThrow()
    await editors.remove(b.id)
    expect((await editors.list()).map((e) => e.name)).toEqual(['Studio Claude', 'ChatGPT Plus', 'This computer'])
    expect(events.some((e) => e.type === 'editors-changed')).toBe(true)
    expect(dirs.editors).toContain('editors')
    db.sql.close()
  }, 60_000)
  it('needs an editor for Claude and Codex runs, and validates its id', () => {
    const base = { projectId: '00000000-0000-4000-8000-000000000000', agent: 'claude', model: '', effort: '', role: 'editor', text: 'x', time: null, range: null, attachments: [], resume: false }
    expect(agentRequest.parse(base).editorId).toBeNull()
    expect(() => agentRequest.parse({ ...base, editorId: 'not-a-uuid' })).toThrow()
  })
})

describe('storyboard format', () => {
  it('round-trips the canonical format', () => {
    const board = { title: 'Aurora teaser', intro: 'One idea: hear the room.', scenes: [
      { ...blankScene(0, 0, 2.5), title: 'Hook', dialogue: 'Hear the room.', visuals: 'Speaker on black\nSlow push in', status: 'built' as const },
      { ...blankScene(1, 2.5, 6), title: 'End card', assets: 'assets/images/logo.png' }
    ] }
    const text = serializeStoryboard(board)
    expect(text).toContain('## Scene 1: Hook')
    expect(text).toContain('- Time: 0.0–2.5s')
    const back = parseStoryboard(text)
    expect(back.title).toBe('Aurora teaser')
    expect(back.intro).toBe('One idea: hear the room.')
    expect(back.scenes).toHaveLength(2)
    expect(back.scenes[0]).toMatchObject({ title: 'Hook', start: 0, end: 2.5, status: 'built', dialogue: 'Hear the room.', visuals: 'Speaker on black\nSlow push in' })
    expect(back.scenes[1]).toMatchObject({ title: 'End card', start: 2.5, end: 6, assets: 'assets/images/logo.png' })
  })
  it('reads storyboards agents wrote in other styles', () => {
    const text = `# Storyboard\n\n### Scene 1 — Open\n- **Start:** 00:00.000\n- **End:** 00:01.500\n- **Voiceover:** Meet Aurora\n- **SFX:** whoosh\n- extra thought\n\n## Scene 2: Reveal\n- Timing: 1.5s - 4s\n- Motion: scale up`
    const board = parseStoryboard(text)
    expect(board.scenes).toHaveLength(2)
    expect(board.scenes[0]).toMatchObject({ title: 'Open', start: 0, end: 1.5, dialogue: 'Meet Aurora', sound: 'whoosh', notes: 'extra thought' })
    expect(board.scenes[1]).toMatchObject({ title: 'Reveal', start: 1.5, end: 4, animation: 'scale up' })
  })
  it('parses times', () => {
    expect(parseSeconds('1.5s')).toBe(1.5)
    expect(parseSeconds('01:02.5')).toBe(62.5)
    expect(parseSeconds('1:00:00')).toBe(3600)
    expect(parseSeconds('soon')).toBeNull()
  })
})

describe('QA workflow', () => {
  it('reads, ticks and appends timestamped issues', () => {
    const md = '# QA review\n\n- [ ] 00:03.200 Logo clips the top safe area\n- [x] 00:05.000–00:06.500 Music too loud\n- [ ] Typo in the end card\nNot an issue'
    const issues = parseQa(md)
    expect(issues).toHaveLength(3)
    expect(issues[0]).toMatchObject({ text: 'Logo clips the top safe area', time: 3.2, end: null, done: false })
    expect(issues[1]).toMatchObject({ time: 5, end: 6.5, done: true })
    expect(issues[2]).toMatchObject({ time: null, text: 'Typo in the end card' })
    const ticked = setQaDone(md, issues[0].id, true)
    expect(parseQa(ticked)[0].done).toBe(true)
    expect(() => setQaDone(md.replace('Logo', 'Badge'), issues[0].id, true)).toThrow(/changed/)
    expect(appendQa('', 'Fade is abrupt', 2)).toBe('# QA review\n\n- [ ] 00:02.000 Fade is abrupt\n')
    expect(parseQa(appendQa(md, 'New one', null)).at(-1)!.text).toBe('New one')
  })
  it('lists everything that blocks sign-off', () => {
    const ready: QaState = { issues: [], manual: [{ item: 'x', status: 'pass', note: '' }], validation: { ok: true, errors: 0, warnings: 1, ranAt: '' }, render: null, missingAssets: 0, scenesOpen: 2, signedOff: null, rounds: 0 }
    expect(qaBlockers(ready)).toEqual([])
    expect(qaBlockers({ ...ready, validation: null })).toEqual(['Run the composition check'])
    expect(qaBlockers({ ...ready, issues: [{ id: '1', text: 'a', time: null, end: null, done: false, source: '' }], manual: [{ item: 'x', status: 'fail', note: '' }], missingAssets: 1 }))
      .toEqual(['1 open issue', '1 checklist item not passed', '1 missing asset'])
  })
  it('gives storyboard and QA editors the file formats', () => {
    const req: AgentRequest = { projectId: '00000000-0000-4000-8000-000000000000', agent: 'claude', editorId: null, model: '', effort: '', role: 'storyboard', text: 'Plan it', time: null, range: null, attachments: [], resume: false }
    expect(composePrompt(req, null)).toContain('## Scene 1:')
    expect(composePrompt({ ...req, role: 'qa' }, null)).toContain('studio/QA.md')
    expect(composePrompt({ ...req, role: 'editor' }, null)).not.toContain('## Scene 1:')
  })
})

describe('library', () => {
  it('keeps compositions and leaves project state, history and big media out of templates', () => {
    expect(templateKeeps('index.html', 10, false)).toBe(true)
    expect(templateKeeps('compositions/end-card.html', 10, false)).toBe(true)
    expect(templateKeeps('assets/vendor/gsap.min.js', 10, false)).toBe(true)
    expect(templateKeeps('studio/DIRECTION.md', 10, false)).toBe(true)
    for (const path of ['CLAUDE.md', 'PROJECT_CONTEXT.md', 'studio/NOTES.md', 'studio/QA.md', 'studio/project.json', 'renders/v1.mp4', '.claude/skills/x/SKILL.md', '.studio/frames/a.png']) {
      expect(templateKeeps(path, 10, true)).toBe(false)
    }
    expect(templateKeeps('assets/images/logo.png', 10, false)).toBe(false)
    expect(templateKeeps('assets/images/logo.png', 10, true)).toBe(true)
    expect(templateKeeps('assets/video/a.mp4', 500 * 1024 * 1024, true)).toBe(false)
  })
  it('finds the assets a component uses', () => {
    const html = `<div data-composition-id="end" data-width="1080" data-height="1920" data-duration="3"><img src="../assets/images/logo%20v2.png"><audio src="assets/audio/sting.wav"></audio><script src="assets/vendor/gsap.min.js"></script><div style="background:url('assets/images/bg.jpg')"></div><a href="assets/../../secret"></a></div>`
    expect(referencedAssets(html)).toEqual(['assets/audio/sting.wav', 'assets/images/bg.jpg', 'assets/images/logo v2.png'])
    expect(compositionMeta(html)).toEqual({ width: 1080, height: 1920, duration: 3 })
  })
  it('tracks which composition files use an asset', () => {
    const dir = temp()
    mkdirSync(join(dir, 'compositions'))
    mkdirSync(join(dir, 'assets', 'vendor'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<video src="assets/video/a.mp4"></video>')
    writeFileSync(join(dir, 'compositions', 'end.html'), '<img src="../assets/images/logo.png">')
    writeFileSync(join(dir, 'assets', 'vendor', 'x.js'), 'assets/images/unused.png')
    const text = compositionText(dir)
    expect(usage(text, 'assets/video/a.mp4')).toEqual(['index.html'])
    expect(usage(text, 'assets/images/logo.png')).toEqual(['compositions/end.html'])
    expect(usage(text, 'assets/images/unused.png')).toEqual([])
  })
})

describe('database', () => {
  it('migrates a phase 1 database forward', () => {
    const path = join(temp(), 'old.db')
    const db = new Database(path)
    expect((db.get('PRAGMA user_version') as { user_version: number }).user_version).toBe(MIGRATIONS.length)
    db.run("INSERT INTO projects(id, dir, status, data, createdAt, updatedAt) VALUES('p', 'x', 'brief', '{}', '', '')")
    db.run("INSERT INTO assets(id,projectId,name,kind,relPath,sourcePath,size,fingerprint,createdAt) VALUES('a','p','n','image','r','s',1,'f','')")
    expect(db.get<{ tags: string }>("SELECT tags FROM assets WHERE id = 'a'")!.tags).toBe('')
    db.run("INSERT INTO collections(id, name, createdAt) VALUES('c', 'Kit', '')")
    db.run("INSERT INTO collection_items(collectionId, assetId) VALUES('c', 'a')")
    db.run("DELETE FROM assets WHERE id = 'a'")
    expect(db.all('SELECT * FROM collection_items')).toHaveLength(0)
    db.sql.close()
  })
})
