import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Asset } from '@shared/types'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-editing-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))

const footage = await import('../src/shared/footage')
const { quickEdits, pathSteps } = await import('../src/shared/quick-edits')
const { composePrompt, momentsOf } = await import('../src/main/agents/runner')
const { CLAUDE_ALLOWED, CLAUDE_DENIED, suggestRule } = await import('../src/main/agents/adapters')
const { AGENT_INSTRUCTIONS, LEGACY_INSTRUCTIONS } = await import('../src/main/instructions')
const { buildContext } = await import('../src/main/context')

afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

const words = (text: string, start = 0, step = 0.3) => text.split(' ').map((w, i) => ({ text: w, start: start + i * step, end: start + i * step + 0.25 }))

describe('footage log', () => {
  it('groups words into lines at sentence ends, pauses and fourteen words', () => {
    const w = [...words('Everyone wants the moment.'), ...words('Nobody talks about it', 3), ...words('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen', 6)]
    const lines = footage.groupLines(w)
    expect(lines[0]).toMatchObject({ text: 'Everyone wants the moment.', start: 0 })
    expect(lines[1].text).toBe('Nobody talks about it')
    expect(lines[2].text.split(' ')).toHaveLength(14)
    expect(lines[3].text).toBe('fifteen')
  })

  it('finds pauses and tells speech from music', () => {
    const w = [...words('a b c d'), ...words('e f g h', 3)]
    expect(footage.findPauses(w)).toEqual([[1.15, 3]])
    expect(footage.hasSpeech(w, 5)).toBe(true)
    expect(footage.hasSpeech(words('la la'), 60)).toBe(false)
    expect(footage.hasSpeech(words('oh yeah baby now'), 180)).toBe(false)
  })

  it('counts every pause of 0.3s or more as cuttable, the house rule', () => {
    const w = [{ text: 'So', start: 0, end: 0.2 }, { text: 'here', start: 0.5, end: 0.7 }, { text: 'we', start: 0.9, end: 1 }, { text: 'go.', start: 2, end: 2.2 }]
    expect(footage.findPauses(w)).toEqual([[0.2, 0.5], [1, 2]])
    expect(footage.findPauses(w, 0.7)).toEqual([[1, 2]])
  })

  it('finds filler words but leaves meant words alone', () => {
    const w = words('Um, so I mean, this is kind of great. Uh you know, I like it. Like, really.')
    expect(footage.findFillers(w).map((f) => f.word)).toEqual(['Um', 'I mean', 'Uh', 'you know', 'Like'])
    expect(footage.findFillers(words('I kind of like this a lot'))).toEqual([])
    expect(footage.findFillers(words('Hmm erm ahh'))).toHaveLength(3)
  })

  it('flags a line that starts again the same way as a likely retake', () => {
    const lines = [{ start: 0, end: 2, text: 'The best way to start your day' }, { start: 2.5, end: 5, text: 'Um, the best way to start your morning is coffee.' }, { start: 6, end: 8, text: 'Then go outside.' }]
    const retakes = footage.findRetakes(lines)
    expect(retakes).toHaveLength(1)
    expect(retakes[0].a.start).toBe(0)
    expect(footage.findRetakes([{ start: 0, end: 1, text: 'Success looks sudden from the outside.' }, { start: 1, end: 2, text: 'Success looks sudden, but it took years.' }])).toHaveLength(1)
    expect(footage.findRetakes([{ start: 0, end: 1, text: 'Hello there' }, { start: 1, end: 2, text: 'Hello there' }])).toEqual([])
  })

  it('reads the CLI output and ignores junk', () => {
    expect(footage.parseWords([{ text: 'Hi', start: 0, end: 0.2 }, { text: '', start: 1, end: 2 }, { nope: 1 }])).toEqual([{ text: 'Hi', start: 0, end: 0.2 }])
    expect(footage.parseShots({ shots: [{ start: 0, end: 4.5 }, { start: 'x' }] })).toEqual([{ start: 0, end: 4.5 }])
    expect(footage.parseSheets({ sheets: ['a.jpg', 3] })).toEqual(['a.jpg'])
    expect(footage.overviewEvery(37)).toBe(2)
    expect(footage.overviewEvery(600)).toBe(25)
  })

  it('places lines in film time through trim and speed, keeping only what plays', () => {
    const lines = [{ start: 1, end: 2, text: 'cut' }, { start: 10, end: 12, text: 'kept' }, { start: 30, end: 31, text: 'after' }]
    const film = footage.placeLines(lines, 'a.mp4', { start: 5, end: 10, mediaStart: 8, playbackRate: 2 })
    expect(film).toEqual([{ file: 'a.mp4', text: 'kept', start: 6, end: 7 }])
    expect(footage.spokenDuring(film, 6.5, 6.5)).toHaveLength(1)
    expect(footage.spokenDuring(film, 8, 9)).toHaveLength(0)
  })

  it('writes a short context section and a full log', () => {
    const log = { relPath: 'assets/a.mp4', kind: 'video' as const, duration: 37.4, key: 'k', lines: [{ start: 0, end: 1.4, text: 'Hello there.' }], pauses: [[1.4, 2.2] as [number, number]], speech: true, shots: [{ start: 0, end: 37.4 }], sheets: ['.studio/footage/a/every-2s-1.jpg'], notes: [], loggedAt: '' }
    const section = footage.footageSection([log], [{ file: 'assets/a.mp4', start: 3, end: 4.4, text: 'Hello there.' }])
    expect(section).toContain('## Footage log')
    expect(section).toContain('assets/a.mp4: video, 37.4s, 1 shot, 1 spoken lines')
    expect(section).toContain('3.00–4.40s: "Hello there."')
    const md = footage.footageMarkdown([log], [])
    expect(md).toContain('### Transcript')
    expect(md).toContain('1.40–2.20')
    const rich = { ...log, fillers: [{ word: 'um', start: 0.1, end: 0.3 }], retakes: [], wordsFile: '.studio/footage/a/words.json' }
    expect(footage.footageSection([rich], [])).toContain('1 cuttable pauses (0.3s or more), 1 fillers, 0 likely retakes')
    const richMd = footage.footageMarkdown([rich], [])
    expect(richMd).toContain('0.10–0.30 "um"')
    expect(richMd).toContain('.studio/footage/a/words.json')
    expect(footage.footageSection([], [])).toBe('')
  })
})

describe('quick edits and the path', () => {
  const base = { moment: false, speech: false, music: false, footage: false, built: false }
  it('offers only what fits the project', () => {
    expect(quickEdits(base).map((q) => q.id)).toEqual(['hook'])
    expect(quickEdits({ ...base, speech: true }).map((q) => q.id)).toContain('captions')
    const all = quickEdits({ ...base, speech: true, music: true, footage: true, built: true }).map((q) => q.id)
    expect(all).toEqual(['hook', 'pace', 'beat', 'captions', 'motion', 'audio', 'colour', 'finish'])
    expect(quickEdits({ ...base, moment: true })[0].id).toBe('m-tighten')
    for (const q of quickEdits({ ...base, speech: true, music: true, footage: true, built: true })) expect(q.text.length).toBeGreaterThan(120)
  })

  it('walks the road from brief to delivery', () => {
    const fresh = pathSteps({ analysis: false, direction: false, storyboard: false, built: false, reviewed: false, openIssues: 0 })
    expect(fresh.find((s) => !s.done)?.id).toBe('analyse')
    const built = pathSteps({ analysis: false, direction: false, storyboard: false, built: true, reviewed: false, openIssues: 0 })
    expect(built.find((s) => !s.done)?.id).toBe('review')
    const notes = pathSteps({ analysis: true, direction: true, storyboard: true, built: true, reviewed: true, openIssues: 2 })
    expect(notes.find((s) => !s.done)?.id).toBe('fix')
    expect(pathSteps({ analysis: true, direction: true, storyboard: true, built: true, reviewed: true, openIssues: 0 }).every((s) => s.done)).toBe(true)
  })
})

describe('requests', () => {
  const req = { projectId: '00000000-0000-4000-8000-000000000000', agent: 'claude' as const, editorId: null, model: '', effort: '', role: 'editor' as const, text: 'Tighten this', time: null, range: [4, 8] as [number, number], attachments: [], resume: false, review: false }
  it('shows the editor the moment it is pointed at, and what is said then', () => {
    expect(momentsOf(req)).toEqual([4.15, 6, 7.85])
    expect(momentsOf({ time: 2.5, range: null })).toEqual([2.5])
    expect(momentsOf({ time: null, range: null })).toEqual([])
    const prompt = composePrompt(req, null, { frames: ['.studio/frames/request-1/a.png'], speech: [{ file: 'a.mp4', start: 5, end: 6, text: 'The key line.' }, { file: 'a.mp4', start: 20, end: 21, text: 'Elsewhere.' }] })
    expect(prompt).toContain('Spoken then (film time)')
    expect(prompt).toContain('"The key line."')
    expect(prompt).not.toContain('Elsewhere')
    expect(prompt).toContain('.studio/frames/request-1/a.png')
    expect(composePrompt({ ...req, agent: 'codex' }, null, { frames: ['x.png'] })).toContain('attached as images')
  })

  it('allows the local measuring tools and never the cloud options', () => {
    for (const c of ['transcribe', 'measure', 'media-treatment', 'normalize-audio', 'grade-compare']) expect(CLAUDE_ALLOWED).toContain(`Bash(hyperframes ${c} *)`)
    expect(CLAUDE_DENIED).toContain('Bash(hyperframes *--engine heygen*)')
    expect(CLAUDE_DENIED).toContain('Bash(hyperframes *--describe*)')
    expect(suggestRule('Bash', { command: 'hyperframes transcribe a.mp4 --engine heygen' })).toBeNull()
    expect(suggestRule('Bash', { command: 'hyperframes snapshot . --describe' })).toBeNull()
  })

  it('lets the editor synthesise sound with ffmpeg, without the network or overwriting files', () => {
    for (const shell of ['Bash', 'PowerShell']) {
      expect(CLAUDE_ALLOWED).toContain(`${shell}(ffmpeg -f lavfi *)`)
      expect(CLAUDE_ALLOWED).not.toContain(`${shell}(ffmpeg *)`)
      for (const o of ['*://*', '*http*', '* -y *', '* -y']) expect(CLAUDE_DENIED).toContain(`${shell}(ffmpeg ${o})`)
    }
    expect(AGENT_INSTRUCTIONS).toContain('ffmpeg -f lavfi -i')
  })

  it('teaches editing craft and upgrades projects holding the previous instructions', () => {
    expect(AGENT_INSTRUCTIONS).toContain('## Editing craft')
    expect(AGENT_INSTRUCTIONS).toContain('studio/FOOTAGE.md')
    expect(LEGACY_INSTRUCTIONS).toHaveLength(4)
    expect(LEGACY_INSTRUCTIONS[2]).toContain('## Quality bar\nA senior motion designer will judge this frame by frame.')
    expect(LEGACY_INSTRUCTIONS.some((l) => l === AGENT_INSTRUCTIONS)).toBe(false)
  })

  it('puts the footage log in the project context', () => {
    const project = { name: 'P', client: '', type: '', status: 'editing', deadline: '', width: 1080, height: 1920, fps: 30, duration: 30, platform: 'tiktok', description: '', brief: '', direction: '', brand: '' } as never
    const text = buildContext({ project, timeline: null, assets: [], history: [], version: null, footage: [{ relPath: 'assets/a.mp4', kind: 'video', duration: 10, key: '', lines: [], pauses: [], speech: false, shots: [], sheets: [], notes: [], loggedAt: '' }] }, '')
    expect(text).toContain('## Footage log')
    expect(text).toContain('assets/a.mp4: video, 10.0s, 0 shots, no speech')
  })
})

// A real clip through the real CLI: shots, an overview sheet and a local transcript.
const sample = 'E:/cryothum/real video 6.mp4'
describe.skipIf(!existsSync(sample))('footage log on a real clip', () => {
  it('logs speech, shots and an overview, and caches the result', async () => {
    const { logFootage, cachedFootage, needsLogging } = await import('../src/main/footage')
    const dir = join(sandbox, 'project')
    mkdirSync(join(dir, 'assets'), { recursive: true })
    copyFileSync(sample, join(dir, 'assets', 'talk.mp4'))
    const asset = { relPath: 'assets/talk.mp4', kind: 'video', duration: 37.4, missing: false } as Asset
    expect(needsLogging(dir, [asset])).toBe(true)
    const { logs } = await logFootage(dir, [asset], null)
    expect(logs).toHaveLength(1)
    expect(logs[0].shots.length).toBeGreaterThanOrEqual(1)
    expect(logs[0].sheets[0]).toMatch(/^\.studio\/footage\/.+\.jpg$/)
    expect(existsSync(join(dir, logs[0].sheets[0]))).toBe(true)
    if (!logs[0].notes.some((n) => n.includes('speech model'))) {
      expect(logs[0].speech).toBe(true)
      expect(logs[0].lines[0].text).toMatch(/Everyone wants the moment/)
    }
    expect(readFileSync(join(dir, 'studio', 'FOOTAGE.md'), 'utf8')).toContain('assets/talk.mp4')
    expect(needsLogging(dir, [asset])).toBe(false)
    expect(cachedFootage(dir, [asset]).logs).toHaveLength(1)
  }, 240_000)
})

describe('client revision notes', async () => {
  const { parseClientNotes, noteSeconds, roundStatus } = await import('../src/shared/client-notes')
  it('reads the times clients write, and keeps untimed notes', () => {
    const notes = parseClientNotes([
      '0:04 logo bigger please',
      '- 00:12.5: cut the um',
      '1) [0:20] music too loud',
      '0:04-0:07 too fast',
      'at 4s, swap the colour',
      'Can the CTA come in earlier at 0:25?',
      '1:02:03 end card',
      'Love it overall!',
      '',
      '30 sec mark feels slow'
    ].join('\n'))
    expect(notes.map((n) => [n.time, n.end, n.text])).toEqual([
      [4, null, 'logo bigger please'],
      [12.5, null, 'cut the um'],
      [20, null, 'music too loud'],
      [4, 7, 'too fast'],
      [4, null, 'swap the colour'],
      [25, null, 'Can the CTA come in earlier?'],
      [3723, null, 'end card'],
      [null, null, 'Love it overall!'],
      [30, null, 'mark feels slow']
    ])
    expect(noteSeconds('4 seconds')).toBe(4)
    expect(noteSeconds('nope')).toBeNull()
  })
  it('counts rounds against the deal', () => {
    expect(roundStatus(2, 2)).toEqual({ label: 'Round 2 of 2', over: false })
    expect(roundStatus(3, 2).over).toBe(true)
    expect(roundStatus(1, null).label).toBe('Client round 1')
  })
})

describe('rough assembly', async () => {
  const { keptWords, keptSegments, layout, assemblyHtml, cutsOf } = await import('../src/shared/assembly')
  const w = (text: string, start: number, end: number) => ({ text, start, end })
  // "Hello there. [0.5s pause] Um so this is it. So this is the app."
  const words = [w('Hello', 1, 1.3), w('there.', 1.35, 1.7), w('Um', 2.2, 2.4), w('so', 2.5, 2.6), w('this', 2.65, 2.8), w('is', 2.85, 2.9), w('it.', 2.95, 3.1), w('So', 3.8, 3.9), w('this', 3.95, 4.1), w('is', 4.15, 4.2), w('the', 4.25, 4.3), w('app.', 4.35, 4.7)]
  const fillers = [{ word: 'Um', start: 2.2, end: 2.4 }]
  const retakes = [{ a: { start: 2.5, end: 3.1, text: 'so this is it.' }, b: { start: 3.8, end: 4.7, text: 'So this is the app.' } }]

  it('drops fillers and the earlier take, cuts pauses and keeps handles', () => {
    const kept = keptWords(words, fillers, retakes)
    expect(kept.map((x) => x.text).join(' ')).toBe('Hello there. So this is the app.')
    const segments = keptSegments(kept, 10)
    expect(segments).toEqual([{ from: 0.92, to: 1.78 }, { from: 3.72, to: 4.78 }])
    const { clips, total } = layout(segments)
    expect(clips).toEqual([{ start: 0, duration: 0.86, mediaStart: 0.92 }, { start: 0.86, duration: 1.06, mediaStart: 3.72 }])
    expect(total).toBe(1.92)
    const cuts = cutsOf(segments, clips, fillers, retakes)
    expect(cuts.map((c) => c.reason)).toEqual(['lead-in', 'earlier take + filler'])
  })

  it('never lets handles overlap or leave the file', () => {
    const tight = [w('a', 0.02, 0.2), w('b', 0.55, 0.7)]
    const segments = keptSegments(tight, 0.72)
    expect(segments[0].from).toBe(0)
    expect(segments[0].to).toBeLessThanOrEqual(segments[1].from)
    expect(segments[1].to).toBe(0.72)
  })

  it('writes clips into the root and can be rebuilt without piling up', () => {
    const html = '<html><head><style>#root{}</style>\n</head><body>\n    <div id="root" data-composition-id="main" data-start="0" data-duration="6" data-width="1080" data-height="1920">\n      <h1 id="title" class="clip" data-start="0" data-duration="6">Hi</h1>\n    </div>\n</body></html>'
    const input = { video: 'assets/video/talk.mp4', ...layout([{ from: 1, to: 2 }, { from: 3, to: 3.5 }]), music: { src: 'assets/audio/bed.wav', duration: 30 } }
    const once = assemblyHtml(html, input)
    const twice = assemblyHtml(once, input)
    expect(twice).toBe(once)
    expect(once.match(/<video /g)).toHaveLength(2)
    expect(once).toContain('data-duration="1.5" data-width')
    expect(once).toContain('data-media-start="3" data-track-index="1" data-has-audio="true" data-fade-in="0.01"')
    expect(once).toMatch(/<audio id="assembly-music"[^>]*data-duration="1.5"[^>]*data-volume="0.126"/)
    expect(once).toContain('<h1 id="title"')
    expect(() => assemblyHtml(html, { ...input, clips: [] })).toThrow()
    const scored = html.replace('<h1', '<audio id="score" src="assets/audio/own.wav" data-start="0"></audio><h1')
    expect(assemblyHtml(scored, input)).not.toContain('assembly-music')
  })
})
