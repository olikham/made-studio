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

const { parseReview, reviewedByEditor, decideRound, reviewPrompt, findingLines } = await import('../src/shared/review')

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

  it('sends one round when the check found errors, even after the editor reviewed', () => {
    const base = { agent: 'claude' as const, reviewed: true, enabled: true, images: ['a.jpg'], cancelled: false }
    expect(decideRound({ ...base, checkErrors: 2 })).toBe(true)
    expect(decideRound({ ...base, checkErrors: 0 })).toBe(false)
    expect(decideRound({ ...base, images: [], checkErrors: 1 })).toBe(true)
    expect(decideRound({ ...base, checkErrors: 3, requested: true })).toBe(false)
    expect(decideRound({ ...base, checkErrors: 3, enabled: false })).toBe(false)
  })

  it('lists the check findings in the review prompt, errors first', () => {
    const f = (severity: 'error' | 'warning', message: string, time: number | null = null) => ({ severity, category: 'layout', code: 'x', message, time, selector: time != null ? '#title' : null, file: null, fix: null })
    const findings = [f('warning', 'Low contrast'), f('error', 'Text clipped', 3.2), f('error', 'Overlap')]
    const text = reviewPrompt(['a/b.jpg'], 'claude', undefined, findings)
    expect(text).toContain('hyperframes check found 2 errors')
    expect(text.indexOf('Text clipped')).toBeLessThan(text.indexOf('Low contrast'))
    expect(text).toContain('- [layout] Text clipped at 00:03.200 (#title)')
    expect(text).toContain('- [warning, layout] Low contrast')
    expect(reviewPrompt(['a/b.jpg'], 'claude')).not.toContain('hyperframes check found')
    expect(reviewPrompt([], 'claude', 'Make it pop', findings)).toContain('ran hyperframes check on your edit and it failed')
    const many = Array.from({ length: 20 }, (_, i) => f('error', `E${i}`))
    expect(findingLines(many)).toHaveLength(12)
  })

  it('lists the images for Claude and says they are attached for ChatGPT', () => {
    const claude = reviewPrompt(['a/b.jpg'], 'claude')
    expect(claude).toContain('  - a/b.jpg')
    expect(claude).toContain('If nothing fails, change nothing')
    const codex = reviewPrompt(['a/b.jpg'], 'codex')
    expect(codex).toContain('attached')
    expect(codex).not.toContain('a/b.jpg')
    for (const text of [claude, codex]) expect(text).toContain('Start your reply with one line per image')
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

const { parseAudioBeats, readPlacement, musicClip, beatsSection, beatKey } = await import('../src/shared/beats')

describe('beat map', () => {
  const place = { start: 2, end: 20, mediaStart: 0, playbackRate: 1 }
  it('moves file-time beats into film time', () => {
    const map = parseAudioBeats(fixture('audio-click.json'), place)!
    expect(map.bpm).toBe(120)
    expect(map.beats[0]).toBe(2.055)
    expect(map.downbeats).toEqual([2.505, 4.505, 6.505, 8.505])
  })

  it('drops beats from the trimmed-off part and past the clip end', () => {
    const map = parseAudioBeats(fixture('audio-click.json'), { start: 1, end: 6, mediaStart: 0.5, playbackRate: 1 })!
    expect(map.beats[0]).toBe(1.005) // file 0.505 lands at 1 + (0.505 - 0.5)
    expect(Math.max(...map.beats)).toBeLessThanOrEqual(6)
    expect(map.beats).not.toContain(0.555)
  })

  it('reads the clip placement, and has no map without beats', () => {
    expect(readPlacement(fixture('audio-placement.json'))).toEqual({ start: 1, end: 6, mediaStart: 0.5, playbackRate: 1 })
    expect(readPlacement({})).toBeNull()
    expect(parseAudioBeats({ items: [{ beats: { times: [] } }] }, place)).toBeNull()
    expect(parseAudioBeats(null, place)).toBeNull()
  })

  const clip = (id: string, start: number, end: number, tag = 'audio') => ({ id, label: id, tag, kind: 'audio', start, end, file: 'index.html', trackIndex: 2, src: `assets/${id}.wav`, ref: `#${id}`, nested: false, warnings: [], elementId: id, localStart: start, editable: false })
  const line = (...clips: ReturnType<typeof clip>[]) => ({ duration: 20, tracks: [{ kind: 'audio', clips }] })

  it('takes the longest audio clip of five seconds or more as the music', () => {
    expect(musicClip(line(clip('whoosh', 0, 1.2), clip('song', 0, 12)))?.elementId).toBe('song')
    expect(musicClip(line(clip('whoosh', 0, 1.2)))).toBeNull()
    expect(musicClip(line(clip('video', 0, 12, 'video')))).toBeNull()
    expect(musicClip({ duration: 0, tracks: [] })).toBeNull()
  })

  it('writes a context section with at most 200 beats', () => {
    expect(beatsSection(null)).toBe('')
    const beats = Array.from({ length: 250 }, (_, i) => i * 0.5)
    const text = beatsSection({ file: 'assets/song.wav', bpm: 120, beats, downbeats: [0, 2] })
    expect(text).toContain('## Music beats')
    expect(text).toContain('Tempo: 120 bpm')
    expect(text).toContain('Downbeats (s): 0.00, 2.00')
    expect(text.match(/Beats \(s\): (.*)/)![1].split(', ')).toHaveLength(200)
  })

  it('changes the cache key when the file or the clip changes', () => {
    const c = clip('song', 0, 12)
    const a = beatKey(c, { size: 10, mtimeMs: 1 })
    expect(beatKey(c, { size: 10, mtimeMs: 2 })).not.toBe(a)
    expect(beatKey({ ...c, start: 1 }, { size: 10, mtimeMs: 1 })).not.toBe(a)
    expect(beatKey(c, { size: 10, mtimeMs: 1 })).toBe(a)
  })
})

describe('beat map on a real project', async () => {
  const { cpSync, mkdtempSync, utimesSync, existsSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { execFileSync } = await import('node:child_process')
  const { beatMap } = await import('../src/main/beats')
  const { timeline } = await import('../src/main/hyperframes')
  const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true } catch { return false } })()

  it.skipIf(!hasFfmpeg)('measures a trimmed music clip in film time and recomputes when the file changes', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'msbeat-')), 'p')
    cpSync('examples/made-by-ollie-ident', dir, { recursive: true })
    const wav = join(dir, 'assets', 'beat.wav')
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.05,apad=pad_dur=0.45', '-t', '0.5', join(dir, 'click.wav')])
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-stream_loop', '15', '-i', join(dir, 'click.wav'), '-t', '8', wav])
    const html = join(dir, 'index.html')
    const { readFileSync: read, writeFileSync: write } = await import('node:fs')
    write(html, read(html, 'utf8').replace('data-fps="30">', 'data-fps="30">\n<audio id="music" src="assets/beat.wav" data-start="1" data-duration="5" data-media-start="0.5" data-track-index="2"></audio>'))
    const line = await timeline(dir)
    const map = (await beatMap(dir, line))!
    expect(map.file).toBe('assets/beat.wav')
    expect(map.bpm).toBe(120)
    expect(map.beats[0]).toBeCloseTo(1.005, 2)
    expect(Math.max(...map.beats)).toBeLessThanOrEqual(6)
    expect(existsSync(join(dir, '.studio', 'beats.json'))).toBe(true)
    // Same file: served from the cache. A newer file: measured again (the cached key changes).
    const key = () => JSON.parse(read(join(dir, '.studio', 'beats.json'), 'utf8')).key
    const first = key()
    utimesSync(wav, new Date(), new Date(Date.now() + 5000))
    await beatMap(dir, line)
    expect(key()).not.toBe(first)
  }, 120_000)

  it('has no beat map without music', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'msbeat-')), 'p')
    cpSync('examples/made-by-ollie-ident', dir, { recursive: true })
    expect(await beatMap(dir, await timeline(dir))).toBeNull()
  }, 60_000)
})

describe('beat snapping', async () => {
  const { snapTargets } = await import('../src/shared/timeline-edit')
  it('offers beats as snap targets next to markers and clip edges', () => {
    const points = snapTargets({ total: 10, time: 3, markers: [4], range: null, clips: [{ id: 'a', start: 1, end: 2 }, { id: 'b', start: 5, end: 6 }], skip: 'a', beats: [1.505, 2.005] })
    expect(points).toEqual(expect.arrayContaining([0, 10, 3, 4, 5, 6, 1.505, 2.005]))
    expect(points).not.toContain(1)
  })
})

describe('platform checks', async () => {
  const { checkArgs, loudnessItems, flashItems } = await import('../src/shared/platform-checks')

  it('checks safe areas for the project platform and samples transitions', () => {
    expect(checkArgs('tiktok')[0]).toBe('--safe-zone=tiktok')
    expect(checkArgs('reels')[0]).toBe('--safe-zone=reels')
    expect(checkArgs('shorts')[0]).toBe('--safe-zone=shorts')
    expect(checkArgs('youtube')[0]).toBe('--safe-zone=standard')
    expect(checkArgs('custom')[0]).toBe('--safe-zone=standard')
    expect(checkArgs('square')).toEqual(['--safe-zone=standard', '--at-transitions', '--max-transition-samples=24'])
  })

  it('warns on loudness away from -14 LUFS and true peak above -1 dBTP, never failing', () => {
    const quiet = loudnessItems(fixture('audio-click.json'))!
    expect(quiet.find((i) => i.label === 'Loudness')).toMatchObject({ status: 'warn', detail: '-30.1 LUFS (target -14)' })
    expect(quiet.find((i) => i.label === 'True peak')).toMatchObject({ status: 'pass' })
    const hot = loudnessItems({ items: [{ loudness: { lufsIntegrated: -14.5, truePeakDb: -0.5 } }] })!
    expect(hot.find((i) => i.label === 'Loudness')!.status).toBe('pass')
    expect(hot.find((i) => i.label === 'True peak')).toMatchObject({ status: 'warn', detail: '-0.5 dBTP (limit -1)' })
    expect([...quiet, ...hot].some((i) => i.status === 'fail')).toBe(false)
    expect(loudnessItems({ items: [{}] })).toBeNull()
    expect(loudnessItems(null)).toBeNull()
  })

  it('finds single-frame flashes in a render', () => {
    const flash = flashItems(fixture('measure-cuts-flash.json'))!
    expect(flash).toHaveLength(1)
    expect(flash[0].status).toBe('warn')
    expect(flash[0].detail).toContain('2.00s')
    expect(flashItems({ ok: true, fps: 30, not_cuts: [], shots: [{ start: 0, end: 4, seconds: 4 }] })![0].status).toBe('pass')
    // A one-frame shot between two cuts is a flash too; the first and last shots never are.
    const shots = flashItems({ ok: true, fps: 30, not_cuts: [], shots: [{ start: 0, end: 0.03, seconds: 0.03 }, { start: 0.03, end: 2, seconds: 1.97 }, { start: 2, end: 2.033, seconds: 0.033 }, { start: 2.033, end: 4, seconds: 1.97 }] })!
    expect(shots[0]).toMatchObject({ status: 'warn', detail: 'Single-frame flash at 2.00s' })
    expect(flashItems({ ok: false })).toBeNull()
  })
})

describe('final review fixes', async () => {
  const review = await import('../src/shared/review')

  it('ends a run stopped during the review frames as cancelled', () => {
    expect(review.finalStatus('completed', true)).toBe('cancelled')
    expect(review.finalStatus('completed', false)).toBe('completed')
    expect(review.finalStatus('failed', true)).toBe('cancelled')
  })

  it('tells composition edits and image attachments apart by their real extension', () => {
    expect(review.isCompositionEdit('index.html')).toBe(true)
    expect(review.isCompositionEdit('compositions/intro.js')).toBe(true)
    expect(review.isCompositionEdit('data.ndjson')).toBe(false)
    expect(review.isCompositionEdit('notes-html')).toBe(false)
    expect(review.isCompositionEdit('studio/project.json')).toBe(false)
    expect(review.isImage('a/frame.jpg')).toBe(true)
    expect(review.isImage('x.apng')).toBe(false)
  })

  it('does not send an automatic round after a round you asked for', () => {
    expect(review.decideRound({ agent: 'codex', reviewed: false, enabled: true, images: ['a.jpg'], cancelled: false, requested: true })).toBe(false)
  })

  it('labels a round as sent only when it was', () => {
    const e = { t: 'review' as const, round: 1, images: ['a'], reviewedByEditor: false }
    expect(review.reviewLabel({ ...e, sent: true })).toBe('Review round sent: the editor had not looked at its frames')
    expect(review.reviewLabel({ ...e, sent: false })).toBe('The editor did not look at its frames; no round was sent')
    expect(review.reviewLabel({ ...e, reviewedByEditor: true, sent: false })).toBe('Editor reviewed its frames')
    expect(review.reviewLabel({ ...e, round: 2, reviewedByEditor: true, sent: false })).toBe('Frames after the review round')
    expect(review.reviewLabel({ ...e, images: [], sent: false, error: 'boom' })).toBe('Review frames could not be taken: boom')
  })

  it('does not cache a failed beat measurement, and reads only what is cached without measuring', async () => {
    const { cpSync, mkdtempSync, writeFileSync: write, readFileSync: read, existsSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { beatMap, cachedBeatMap } = await import('../src/main/beats')
    const { timeline } = await import('../src/main/hyperframes')
    const dir = join(mkdtempSync(join(tmpdir(), 'msbeat-')), 'p')
    cpSync('examples/made-by-ollie-ident', dir, { recursive: true })
    write(join(dir, 'assets', 'broken.wav'), 'not audio at all')
    const html = join(dir, 'index.html')
    write(html, read(html, 'utf8').replace('data-fps="30">', 'data-fps="30">\n<audio id="song" src="assets/broken.wav" data-start="0" data-duration="6" data-track-index="2"></audio>'))
    const line = await timeline(dir)
    expect(cachedBeatMap(dir, line)).toBeNull()
    expect(await beatMap(dir, line)).toBeNull()
    expect(existsSync(join(dir, '.studio', 'beats.json'))).toBe(false)
  }, 120_000)
})

describe('deferred fixes', async () => {
  const { execFileSync } = await import('node:child_process')
  const { cpSync, mkdtempSync, mkdirSync, utimesSync, existsSync, writeFileSync: write, readFileSync: read } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true } catch { return false } })()

  it.skipIf(!hasFfmpeg)('moves the beats when the music is trimmed differently, without measuring the file again', async () => {
    const { beatMap, cachedBeatMap } = await import('../src/main/beats')
    const { timeline } = await import('../src/main/hyperframes')
    const dir = join(mkdtempSync(join(tmpdir(), 'msbeat-')), 'p')
    cpSync('examples/made-by-ollie-ident', dir, { recursive: true })
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.05,apad=pad_dur=0.45', '-t', '0.5', join(dir, 'click.wav')])
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-stream_loop', '15', '-i', join(dir, 'click.wav'), '-t', '8', join(dir, 'assets', 'beat.wav')])
    const html = join(dir, 'index.html')
    const original = read(html, 'utf8')
    const place = (mediaStart: string) => write(html, original.replace('data-fps="30">', `data-fps="30">\n<audio id="music" src="assets/beat.wav" data-start="1" data-duration="5" data-media-start="${mediaStart}" data-track-index="2"></audio>`))
    place('0.5')
    expect((await beatMap(dir, await timeline(dir)))!.beats[0]).toBeCloseTo(1.005, 2)
    const fileKey = JSON.parse(read(join(dir, '.studio', 'beats.json'), 'utf8')).fileKey
    place('0.75')
    utimesSync(html, new Date(), new Date(Date.now() + 5000))
    const line = await timeline(dir)
    expect(cachedBeatMap(dir, line)).toBeNull() // the trim changed: the old map no longer applies
    const moved = (await beatMap(dir, line))!
    expect(moved.beats[0]).toBeCloseTo(1.255, 2) // file 1.005 lands at 1 + (1.005 - 0.75)
    expect(JSON.parse(read(join(dir, '.studio', 'beats.json'), 'utf8')).fileKey).toBe(fileKey)
    expect(cachedBeatMap(dir, line)!.beats[0]).toBeCloseTo(1.255, 2)
  }, 180_000)

  it('gives a fresh conversation the request when the editor’s conversation cannot be continued', async () => {
    const { reviewPrompt } = await import('../src/shared/review')
    const fresh = reviewPrompt(['a.jpg'], 'claude', 'Make the title bigger')
    expect(fresh).toContain('Your edit answered this request:\n> Make the title bigger')
    expect(reviewPrompt(['a.jpg'], 'claude')).not.toContain('Your edit answered')
  })

  it('keeps only image paths inside the project, without throwing', async () => {
    const { insideOnly } = await import('../src/main/paths')
    const root = mkdtempSync(join(tmpdir(), 'msin-'))
    const kept = insideOnly(root, ['.studio/review/x/1/a.jpg', join(root, 'b.jpg'), 'C:/Windows/c.jpg', '../d.jpg', 'bad\0name.jpg'])
    expect(kept).toEqual([join(root, '.studio', 'review', 'x', '1', 'a.jpg'), join(root, 'b.jpg')])
  })

  it('builds a project file URL whatever the folder ends with, and keeps absolute paths as they are', async () => {
    const { projectFileUrl } = await import('../src/shared/review')
    const decode = (url: string) => decodeURIComponent(url.split('?p=')[1])
    expect(decode(projectFileUrl('E:\\Proj\\', '.studio/a.jpg'))).toBe('E:\\Proj/.studio/a.jpg')
    expect(decode(projectFileUrl('E:/Proj/', '.studio/a.jpg'))).toBe('E:/Proj/.studio/a.jpg')
    expect(decode(projectFileUrl('E:\\Proj', 'E:\\Other\\b.jpg'))).toBe('E:\\Other\\b.jpg')
    expect(projectFileUrl('E:\\Proj', 'a.jpg').startsWith('msmedia://file/?p=')).toBe(true)
  })

  it('keeps the review frames of the newest editor runs only', async () => {
    const { pruneReviews } = await import('../src/main/hyperframes')
    const dir = mkdtempSync(join(tmpdir(), 'msrev-'))
    const base = Date.now() - 100_000
    for (let i = 0; i < 5; i++) {
      const folder = join(dir, '.studio', 'review', `s${i}`)
      mkdirSync(join(folder, '1'), { recursive: true })
      write(join(folder, '1', 'a.jpg'), 'x')
      utimesSync(folder, new Date(base + i * 1000), new Date(base + i * 1000))
    }
    pruneReviews(dir, 2, 's0')
    expect(['s0', 's1', 's2', 's3', 's4'].map((s) => existsSync(join(dir, '.studio', 'review', s)))).toEqual([true, false, false, true, true])
    expect(() => pruneReviews(join(dir, 'missing'), 2, 'x')).not.toThrow()
  })
})

describe('house quality lint', async () => {
  const { houseLint, clipsOf } = await import('../src/shared/house-lint')
  const { readFileSync } = await import('node:fs')
  const page = (body: string, css = '', script = '', duration = 6) => `<!doctype html><html><head><style>${css}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${duration}" data-width="1080" data-height="1920">${body}</div>
<script>${script}</script></body></html>`
  const codes = (html: string) => houseLint(html).map((f) => f.code)

  it('passes the bundled example with no errors', () => {
    const html = readFileSync('examples/made-by-ollie-ident/index.html', 'utf8')
    const found = houseLint(html)
    expect(found.filter((f) => f.severity === 'error')).toEqual([])
    expect(found.every((f) => f.category === 'house')).toBe(true)
    expect(clipsOf(html).map((c) => c.id)).toEqual(['open', 'close'])
  })

  it('flags small type, scaled for landscape', () => {
    expect(codes(page('<p class="clip" data-start="0" data-duration="6">Hi there</p>', '.cap { font-size: 30px; }'))).toContain('house_small_text')
    expect(codes(page('<p class="clip" data-start="0" data-duration="6">Hi there</p>', 'h1 { font-size: 64px; }'))).not.toContain('house_small_text')
    const wide = page('<p class="clip" data-start="0" data-duration="6">Hi</p>', 'p { font-size: 36px }').replace('data-width="1080" data-height="1920"', 'data-width="1920" data-height="1080"')
    expect(codes(wide)).toContain('house_small_text')
    expect(codes(page('<p class="clip" data-start="0" data-duration="6" style="font-size: 20px">Hi</p>'))).toContain('house_small_text')
  })

  it('flags too many words and holds too short to read', () => {
    expect(codes(page('<p class="clip" data-start="0" data-duration="6">One two three four five six seven eight nine ten</p>'))).toContain('house_too_many_words')
    expect(codes(page('<p class="clip" data-start="0" data-duration="0.6">Short line here</p><p class="clip" data-start="0.6" data-duration="5.4">End card</p>'))).toContain('house_short_hold')
    expect(codes(page('<p class="clip" data-start="0" data-duration="2">Six words held for long enough</p><p class="clip" data-start="2" data-duration="4">End</p>'))).not.toContain('house_short_hold')
  })

  it('judges a scene by its timed parts, not their sum', () => {
    const scene = '<section class="clip" data-start="0" data-duration="6"><p class="clip" data-start="0" data-duration="3">Five words in this line</p><p class="clip" data-start="3" data-duration="3">And five more words here</p></section>'
    expect(codes(page(scene))).not.toContain('house_too_many_words')
  })

  it('checks the ending is held and filled', () => {
    expect(codes(page('<p class="clip" data-start="0" data-duration="4">Hello</p>'))).toContain('house_empty_ending')
    expect(codes(page('<p class="clip" data-start="0" data-duration="5">Hello</p><p class="clip" data-start="5" data-duration="1">Buy now</p>'))).toContain('house_short_ending')
    expect(codes(page('<p class="clip" data-start="0" data-duration="4">Hello</p><p class="clip" data-start="4" data-duration="2">Buy now</p>'))).not.toContain('house_short_ending')
  })

  it('flags linear eases on moves and placeholder copy as an error', () => {
    const body = '<p id="t" class="clip" data-start="0" data-duration="6">Hello</p>'
    expect(codes(page(body, '', 'tl.from("#t", { y: 40, duration: 0.5, ease: "none" }, 0);'))).toContain('house_linear_ease')
    expect(codes(page(body, '', 'tl.from("#t", { y: 40, duration: 0.5, ease: "power3.out" }, 0);'))).not.toContain('house_linear_ease')
    const lorem = houseLint(page('<p class="clip" data-start="0" data-duration="6">Lorem ipsum dolor</p>'))
    expect(lorem.find((f) => f.code === 'house_placeholder')?.severity).toBe('error')
  })
})
