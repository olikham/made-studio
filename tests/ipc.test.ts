import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'

vi.hoisted(() => { process.env.MADE_STUDIO_DATA_DIR = `${process.env.TEMP ?? '/tmp'}/made-studio-ipc-${process.pid}/data` })
vi.mock('electron', () => {
  const nothing = () => undefined
  return {
    app: { getAppPath: () => process.cwd(), setPath: nothing, getVersion: () => '0.0.0' },
    shell: { openPath: async () => '', showItemInFolder: nothing, openExternal: async () => {}, trashItem: async () => {} },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showSaveDialog: async () => ({ canceled: true }) },
    BrowserWindow: class {}, nativeImage: { createFromPath: () => ({ isEmpty: () => true }) }, clipboard: { writeText: nothing }
  }
})

const { createHandlers } = await import('../src/main/ipc')
const { REQUIRED, checkInput } = await import('../src/main/ipc-input')

/** A stand-in for every service: any property is a function that returns another stand-in. */
function stub(): unknown {
  const fn = () => stub()
  return new Proxy(fn, {
    get: (_t, key) => (key === 'then' ? undefined : key === Symbol.iterator ? undefined : key === Symbol.toPrimitive ? () => '' : stub()),
    apply: () => stub()
  })
}

const handlers = createHandlers(stub() as never, () => null, () => {}, (() => stub()) as never) as Record<string, (input: unknown) => unknown>
const channels = Object.keys(handlers)

describe('every IPC call is checked at the door (U17)', () => {
  it('covers every channel', () => {
    expect(channels.length).toBeGreaterThan(120)
    // The table only names real channels.
    for (const name of Object.keys(REQUIRED)) expect(channels).toContain(name)
  })

  it('an empty call to a channel that needs input stops at the door, never in a TypeError', async () => {
    const wrong: string[] = []
    for (const channel of Object.keys(REQUIRED)) {
      try { await handlers[channel]({}); wrong.push(`${channel}: accepted {}`) } catch (error) {
        if (!(error instanceof ZodError)) wrong.push(`${channel}: ${(error as Error).name}: ${(error as Error).message}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('a channel that needs no input never reads a missing field', async () => {
    // With stand-in services a handler can still fail on what a service returns; it must not fail on its input.
    const unread: string[] = []
    for (const channel of channels.filter((c) => !REQUIRED[c])) {
      try { await handlers[channel]({}) } catch (error) {
        if (error instanceof TypeError && /of undefined|undefined is not/.test(error.message)) unread.push(`${channel}: ${error.message}`)
      }
    }
    expect(unread).toEqual([])
  })

  it('a channel that needs a project says so, with a clear message', () => {
    for (const channel of ['timeline.get', 'qa.get', 'checkpoints.restore', 'render.enqueue', 'assets.import']) {
      expect(() => checkInput(channel, {}), channel).toThrow(ZodError)
    }
    try { checkInput('timeline.get', {}) } catch (error) { expect((error as ZodError).issues[0].message).toBe('projectId is missing.') }
  })

  it('rejects input that is not an object, and wrong types for known fields', () => {
    expect(() => checkInput('timeline.get', 'abc')).toThrow(ZodError)
    expect(() => checkInput('timeline.get', [1, 2])).toThrow(ZodError)
    expect(() => checkInput('assets.import', { projectId: 'p', paths: 'C:/one-file.mp4' })).toThrow(ZodError)
    expect(() => checkInput('projects.import', { dir: '' })).toThrow(/dir is empty/)
    expect(() => checkInput('markers.add', { projectId: 'p', time: 'soon' })).toThrow(ZodError)
  })

  it('lets real calls through unchanged, null ids and empty patches included', () => {
    const input = { projectId: 'b1c8b9a2-0000-4000-8000-000000000001', time: null, label: '' }
    expect(checkInput('markers.add', input)).toBe(input)
    expect(checkInput('records.save', { kind: 'clients', id: null, data: {} })).toBeTruthy()
    expect(checkInput('assets.list', { projectId: null })).toBeTruthy()
    expect(checkInput('projects.list', undefined)).toBeUndefined()
    expect(checkInput('library.update', { id: 'x', favourite: true })).toBeTruthy()
  })

  it('lets the library buttons through: no id opens the folder, no paths opens the file picker', () => {
    expect(() => checkInput('library.reveal', {})).not.toThrow()
    expect(() => checkInput('library.import', { paths: undefined, category: undefined })).not.toThrow()
  })

  it('every handler parameter the table calls required is one the handler really reads', () => {
    // The table is generated from ipc.ts; if a handler is renamed or loses a field, this catches the drift.
    const source = readFileSync('src/main/ipc.ts', 'utf8')
    for (const [channel, fields] of Object.entries(REQUIRED)) {
      const line = source.split('\n').find((l) => l.startsWith(`    '${channel}': `))
      expect(line, channel).toBeTruthy()
      for (const field of fields) expect(line, `${channel} ${field}`).toMatch(new RegExp(`\\b${field}\\b`))
    }
  })
})

describe('the parts library', () => {
  const ID = '5c0f6c1e-7d1c-4a55-9a53-0f3a4e1b2c3d'
  it('says which field is missing', () => {
    expect(() => checkInput('parts.approve', {})).toThrow(/id is missing/)
    expect(() => checkInput('parts.accept', { id: ID, ids: 'x' })).toThrow(ZodError)
    expect(() => checkInput('parts.exampleMove', { id: ID, exampleId: ID })).toThrow(/to is missing/)
    expect(() => checkInput('parts.note', { id: ID, note: 5 })).toThrow(ZodError)
    expect(checkInput('parts.list', undefined)).toBeUndefined()
  })
  it('a category can be added or deleted, so either name may be nothing', () => {
    expect(() => checkInput('parts.categories', { from: null, to: 'Maps' })).not.toThrow()
    expect(() => checkInput('parts.categories', { from: 'Maps', to: null })).not.toThrow()
  })
  it('an id that is not one never reaches the disk', async () => {
    for (const channel of ['parts.approve', 'parts.remove', 'parts.uploadRemove', 'parts.retry']) await expect((async () => handlers[channel]({ id: '../../x' }))()).rejects.toThrow(ZodError)
  })
})
