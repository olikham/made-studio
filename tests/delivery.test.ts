/** Upgrade set V: loudness finish, captions, covers, delivery pack, review page, transcript search. */
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => { process.env.MADE_STUDIO_DATA_DIR = `${process.env.TEMP ?? '/tmp'}/made-studio-delivery-${process.pid}/data` })
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))
import { spawnSync } from 'node:child_process'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loudnessPlan, loudnormArgs, loudnormFilter, parseLoudnorm, type LoudnormMeasure } from '../src/shared/platform-checks'

const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0

describe('V1 loudness finish', () => {
  const m = (i: number, tp = -6): LoudnormMeasure => ({ input_i: String(i), input_tp: String(tp), input_lra: '3.2', input_thresh: String(i - 10), target_offset: '0.1' })

  it('parses the JSON block loudnorm prints after the log', () => {
    const stderr = 'size=N/A time=00:00:05.00\n[Parsed_loudnorm_0 @ 0000] \n{\n\t"input_i" : "-27.61",\n\t"input_tp" : "-13.01",\n\t"input_lra" : "0.00",\n\t"input_thresh" : "-37.61",\n\t"output_i" : "-14.2",\n\t"target_offset" : "0.20"\n}\n'
    expect(parseLoudnorm(stderr)).toEqual({ input_i: '-27.61', input_tp: '-13.01', input_lra: '0.00', input_thresh: '-37.61', target_offset: '0.20' })
    expect(parseLoudnorm('no json here')).toBeNull()
    expect(parseLoudnorm('{"input_i":"-inf","input_tp":"x"}')).toBeNull()
  })

  it('applies a gain only when the mix is off target or peaks too high', () => {
    expect(loudnessPlan(m(-20))).toMatchObject({ apply: true, gain: 6 })
    expect(loudnessPlan(m(-10))).toMatchObject({ apply: true, gain: -4 })
    expect(loudnessPlan(m(-14.2))).toMatchObject({ apply: false })
    expect(loudnessPlan(m(-14.2, -0.3))).toMatchObject({ apply: true })
    expect(loudnessPlan(m(-60))).toMatchObject({ apply: false })
  })

  it('measures first, then applies the measured values linearly with the picture copied', () => {
    expect(loudnormFilter()).toBe('loudnorm=I=-14:TP=-1:LRA=11:print_format=json')
    const args = loudnormArgs('in.mp4', 'out.mp4', 'mp4', m(-20))
    expect(args.join(' ')).toContain('-c:v copy')
    expect(args.join(' ')).toContain('measured_I=-20:measured_TP=-6')
    expect(args.join(' ')).toContain('linear=true')
    expect(args).toContain('aac')
    expect(loudnormArgs('a.webm', 'b.webm', 'webm', m(-20))).toContain('libopus')
    expect(loudnormArgs('a.webm', 'b.webm', 'webm', m(-20))).not.toContain('-movflags')
    expect(loudnormArgs('a.mov', 'b.mov', 'mov', m(-20))).toContain('pcm_s16le')
  })

  it.runIf(ffmpeg)('brings a quiet clip to -14 LUFS with FFmpeg', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ms-loud-'))
    const input = join(dir, 'quiet.mp4')
    const output = join(dir, 'loud.mp4')
    spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=160x90:d=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-af', 'volume=-26dB', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', input])
    const measure = (file: string) => parseLoudnorm(spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-i', file, '-af', loudnormFilter(), '-f', 'null', '-'], { encoding: 'utf8' }).stderr)!
    const before = measure(input)
    expect(loudnessPlan(before).apply).toBe(true)
    expect(spawnSync('ffmpeg', loudnormArgs(input, output, 'mp4', before)).status).toBe(0)
    expect(existsSync(output)).toBe(true)
    const after = Number(measure(output).input_i)
    expect(Math.abs(after - -14)).toBeLessThan(1)
  }, 60_000)
})

describe('V2 captions from the timeline', async () => {
  const { captionCues, mergeWords, placeWords, toSrt, toVtt, withoutFillers } = await import('../src/shared/captions')
  const w = (text: string, start: number, end = start + 0.25) => ({ text, start, end })

  it('places words by where the clip starts in the file and on the film', () => {
    const words = [w('skip', 1.0), w('hello', 5.0), w('there', 5.3), w('gone', 9.5)]
    // The clip plays file 4.5–8.5s at film 10–14s.
    const placed = placeWords(words, { start: 10, end: 14, mediaStart: 4.5, playbackRate: 1 })
    expect(placed.map((x) => x.text)).toEqual(['hello', 'there'])
    expect(placed[0].start).toBe(10.5)
    // At double speed the times halve.
    expect(placeWords([w('fast', 6.5)], { start: 0, end: 10, mediaStart: 4.5, playbackRate: 2 })[0].start).toBe(1)
  })

  it('drops the fillers the log found and overlapping words from a second track', () => {
    const words = [w('so', 0), w('um', 0.3), w('yes', 0.6)]
    expect(withoutFillers(words, [{ word: 'um', start: 0.3, end: 0.55 }]).map((x) => x.text)).toEqual(['so', 'yes'])
    expect(mergeWords([[w('a', 0), w('b', 1)], [w('x', 0.1), w('c', 2)]]).map((x) => x.text)).toEqual(['a', 'b', 'c'])
  })

  it('groups two to five words, breaking at pauses and sentence ends', () => {
    const words = 'one two three four five six'.split(' ').map((t, i) => w(t, i * 0.3, i * 0.3 + 0.25))
    expect(captionCues(words).map((c) => c.text)).toEqual(['one two three four five', 'six'])
    const sentence = [w('Done.', 0), w('Next', 0.3), w('bit', 0.6), w('later', 1.5)]
    expect(captionCues(sentence).map((c) => c.text)).toEqual(['Done.', 'Next bit', 'later'])
    const long = [w('Extraordinarily', 0), w('comprehensive', 0.3), w('documentation', 0.6), w('everywhere', 0.9)]
    expect(captionCues(long).every((c) => c.text.length <= 42)).toBe(true)
  })

  it('keeps each cue on screen long enough without running into the next', () => {
    const cues = captionCues([w('Hi.', 0, 0.2), w('There', 0.5, 0.7), w('friend', 0.75, 0.9)])
    expect(cues[0]).toMatchObject({ start: 0, end: 0.5 })
    expect(cues[1].end).toBeCloseTo(1.2)
  })

  it('writes SRT and WebVTT', () => {
    const cues = [{ start: 0, end: 1.5, text: 'Hello there' }, { start: 61.25, end: 3725.5, text: 'a --> b & <c>' }]
    expect(toSrt(cues)).toBe('1\r\n00:00:00,000 --> 00:00:01,500\r\nHello there\r\n\r\n2\r\n00:01:01,250 --> 01:02:05,500\r\na --> b & <c>\r\n')
    const vtt = toVtt(cues)
    expect(vtt.startsWith('WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello there\n')).toBe(true)
    expect(vtt).toContain('a → b &amp; &lt;c>')
  })
})

describe('V3 cover candidates', async () => {
  const { COVER_RULES, coverTimes, difference, meanLuma, pickCovers } = await import('../src/shared/covers')
  const frame = (time: number, value: number) => ({ time, pixels: new Uint8Array(256).fill(value) })

  it('offers a moment every two seconds and one into each scene', () => {
    expect(coverTimes(7)).toEqual([1, 3, 5])
    expect(coverTimes(7, [0, 2.5])).toEqual([0.3, 1, 2.8, 3, 5])
    expect(coverTimes(0)).toEqual([])
    expect(coverTimes(1000).length).toBe(48)
  })

  it('leaves out black frames and repeats of a held shot', () => {
    expect(meanLuma(new Uint8Array([0, 255]))).toBe(127.5)
    expect(difference(new Uint8Array([10, 20]), new Uint8Array([20, 10]))).toBe(10)
    const frames = [frame(1, 5), frame(2, 100), frame(3, 102), frame(4, 180), frame(5, 101)]
    expect(pickCovers(frames, { ...COVER_RULES, min: 0 }).map((f) => f.time)).toEqual([2, 4])
    // A held shot still offers a few moments to choose from, never a black one.
    expect(pickCovers(frames, { ...COVER_RULES, min: 3 }).map((f) => f.time)).toEqual([2, 3, 4])
    expect(pickCovers(frames).map((f) => f.time)).toEqual([2, 3, 4, 5])
  })

  it('spreads the kept frames across the video when there are too many', () => {
    const many = Array.from({ length: 50 }, (_, i) => frame(i, 20 + i * 4))
    const kept = pickCovers(many)
    expect(kept.length).toBe(24)
    expect(kept[0].time).toBe(0)
    expect(kept[23].time).toBeGreaterThan(40)
  })
})

describe('V4 delivery pack', async () => {
  const { deliveryNote } = await import('../src/shared/delivery')
  const { zipFolder } = await import('../src/main/zip')
  const { writeFileSync, mkdirSync, readFileSync } = await import('node:fs')

  it('writes a plain README that lists what is in the folder and what changed', () => {
    const note = deliveryNote({
      project: 'Spring launch', client: 'Acme', by: 'Sam Cuts', version: 2, file: 'spring-launch-v2.mp4',
      job: { settings: { preset: 'reels', format: 'mp4', quality: 'delivery', fps: 30, resolution: 'native', gpu: false }, qa: [{ label: 'Loudness', status: 'pass', detail: '-14.1 LUFS (target -14)' }], size: 5_242_880 },
      width: 1080, height: 1920, duration: 75, captions: true, cover: false, sourceIncluded: false,
      fixed: ['00:03.2 Make the logo bigger'], deliveredAt: new Date('2026-12-08T12:00:00Z')
    })
    expect(note).toContain('Spring launch for Acme, version 2')
    expect(note).toContain('1080×1920, 30 fps, 1:15 long, MP4, 5.0 MB')
    expect(note).toContain('captions.srt')
    expect(note).not.toContain('cover.png')
    expect(note).toContain('Instagram Reels. Sound level -14.1 LUFS')
    expect(note).toContain('Changed since the last version\r\n- 00:03.2 Make the logo bigger')
  })

  it('zips a folder that Windows can open', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ms-zip-'))
    const folder = join(dir, 'v1')
    mkdirSync(join(folder, 'source'), { recursive: true })
    writeFileSync(join(folder, 'a.txt'), 'hello')
    writeFileSync(join(folder, 'source', 'b.bin'), Buffer.alloc(3_000_000, 7))
    expect(await zipFolder(folder, join(dir, 'v1.zip'))).toBe(2)
    const out = join(dir, 'out')
    mkdirSync(out)
    expect(spawnSync(join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe'), ['-xf', join(dir, 'v1.zip'), '-C', out]).status).toBe(0)
    expect(readFileSync(join(out, 'a.txt'), 'utf8')).toBe('hello')
    expect(readFileSync(join(out, 'source', 'b.bin')).equals(Buffer.alloc(3_000_000, 7))).toBe(true)
  })
})

describe('V5 offline review page', async () => {
  const { noteClock, notesText, reviewPageHtml } = await import('../src/main/review-page')
  const { parseClientNotes } = await import('../src/shared/client-notes')
  const { createHash } = await import('node:crypto')

  it('writes moments the client-notes parser reads back exactly', () => {
    expect(noteClock(4.53)).toBe('0:04.5')
    expect(noteClock(62)).toBe('1:02.0')
    expect(noteClock(3723.25)).toBe('1:02:03.3')
    const notes = [{ time: 12.4, text: 'Cut the um' }, { time: null, text: 'Love it overall' }, { time: 3.2, text: '  Logo\nbigger ' }, { time: 75, text: '' }]
    const text = notesText(notes)
    expect(text).toBe('0:03.2 Logo bigger\n0:12.4 Cut the um\nLove it overall')
    expect(parseClientNotes(text)).toEqual([
      { time: 3.2, end: null, text: 'Logo bigger' },
      { time: 12.4, end: null, text: 'Cut the um' },
      { time: null, end: null, text: 'Love it overall' }
    ])
  })

  it('is one offline page: only its own script runs, titles are escaped', () => {
    const html = reviewPageHtml({ title: 'Launch <script>x</script>', client: 'A & B', by: '', version: 2, video: 'launch v2.mp4', storageKey: 'k' })
    expect(html).toContain('Launch &lt;script&gt;x&lt;/script&gt;')
    expect(html).toContain('A &amp; B · Version 2')
    expect(html).toContain('src="launch%20v2.mp4"')
    expect(html).not.toMatch(/https?:\/\//)
    const code = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'))
    const hash = createHash('sha256').update(code, 'utf8').digest('base64')
    expect(html).toContain(`script-src 'sha256-${hash}'`)
    expect(html).toContain("default-src 'none'")
    // The page's own functions are the tested ones above.
    expect(code).toContain('function noteClock')
    expect(code).toContain('function notesText')
  })
})

describe('V7 find any spoken moment', async () => {
  const { clipHits, findPhrase, highlightIn, indexClip, normaliseWord, queryWords } = await import('../src/shared/transcript-search')
  const { searchSpoken } = await import('../src/main/transcript-search')
  const { writeFileSync, mkdirSync } = await import('node:fs')
  const words = (text: string, from = 0) => text.split(' ').map((t, i) => ({ text: t, start: from + i * 0.4, end: from + i * 0.4 + 0.3 }))

  it('matches phrases across punctuation, case and curly apostrophes', () => {
    expect(normaliseWord('“Pricing,”')).toBe('pricing')
    expect(normaliseWord('Don’t')).toBe("don't")
    const clip = indexClip('a.mp4', words("So, our PRICING — it's simple. Pricing matters"), [])
    expect(findPhrase(clip, queryWords('pricing'))).toEqual([2, 5])
    expect(findPhrase(clip, queryWords("it’s simple"))).toEqual([3])
    expect(findPhrase(clip, queryWords('our pric'))).toEqual([1])
    expect(findPhrase(clip, queryWords('pric our'))).toEqual([])
  })

  it('returns the line, its index and where to highlight', () => {
    const w = [...words('Hello and welcome', 0), ...words('Our pricing is simple', 5)]
    const lines = [{ start: 0, end: 1.1, text: 'Hello and welcome' }, { start: 5, end: 6.5, text: 'Our pricing is simple' }]
    const [hit] = clipHits(indexClip('clips/talk.mp4', w, lines), queryWords('pricing is'), { id: 'p1', name: 'Launch' })
    expect(hit).toMatchObject({ projectId: 'p1', relPath: 'clips/talk.mp4', time: 5.4, lineIndex: 1, line: 'Our pricing is simple', highlight: [4, 14] })
    expect(highlightIn('Our “pricing”, really', queryWords('pricing'))).toEqual([4, 14])
  })

  it('searches every project, the current one first, and fast at 1,000 minutes', () => {
    const root = mkdtempSync(join(tmpdir(), 'ms-said-'))
    const project = (id: string, updatedAt: string) => {
      const dir = join(root, id)
      mkdirSync(dir)
      return { id, name: id, dir, updatedAt } as never
    }
    const a = project('a', '2026-12-01'), b = project('b', '2026-12-05')
    const log = (dir: string, text: string, minutes = 0) => {
      const list = minutes ? Array.from({ length: minutes * 150 }, (_, i) => ({ text: ['we', 'talk', 'about', 'many', 'things'][i % 5], start: i * 0.4, end: i * 0.4 + 0.3 })).concat(words(text, minutes * 60)) : words(text)
      writeFileSync(join(dir, 'w.json'), JSON.stringify(list))
      return [{ relPath: 'talk.mp4', key: text, speech: true, wordsFile: 'w.json', lines: [{ start: 0, end: 1, text }] }] as never
    }
    const logs = new Map([['a', log((a as { dir: string }).dir, 'the new pricing page', 1000)], ['b', log((b as { dir: string }).dir, 'pricing tiers explained')]])
    const ofProject = (p: { id: string }) => logs.get(p.id)!
    expect(searchSpoken([a, b], ofProject, 'pricing', null).map((h) => h.projectId)).toEqual(['b', 'a'])
    expect(searchSpoken([a, b], ofProject, 'pricing', 'a').map((h) => h.projectId)).toEqual(['a', 'b'])
    expect(searchSpoken([a, b], ofProject, 'pr', null)).toEqual([])
    const started = performance.now()
    searchSpoken([a, b], ofProject, 'new pricing page', null)
    expect(performance.now() - started).toBeLessThan(50)
  })
})
