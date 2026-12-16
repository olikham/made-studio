import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { applyParams, decodeText, detectParams, encodeText, fromFile, fromProject, invalidValue } from '../src/shared/params'
import { comboOf, keyLabel, resolveShortcuts, shortcutProblem } from '../src/shared/shortcuts'
import { sheetCsvUrl, sheetHostAllowed } from '../src/shared/sheets'
import { remainingLabel, renderRemaining } from '../src/shared/render-time'

const sandbox = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? '/tmp'}/made-studio-p4-${process.pid}`
  process.env.MADE_STUDIO_DATA_DIR = `${dir}/data`
  return dir
})
vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), setPath: () => {} }, shell: { trashItem: async () => {} } }))
afterAll(() => rmSync(sandbox, { recursive: true, force: true }))
const { readParams, writeParams } = await import('../src/main/parameters')
const { briefFile } = await import('../src/main/projects')
const { Library } = await import('../src/main/library')
const { dirs } = await import('../src/main/env')

const example = readFileSync('examples/made-by-ollie-ident/index.html', 'utf8')

describe('composition parameters', () => {
  const params = detectParams('index.html', example)
  const find = (label: string) => params.find((p) => p.label === label)!

  it('finds colours, fonts, text and clip timing in a real composition', () => {
    expect(find('Accent')).toMatchObject({ type: 'color', value: '#f0a63f', group: 'Colours' })
    expect(params.find((p) => p.type === 'font')?.value).toBe('Inter, sans-serif')
    expect(find('Kicker')).toMatchObject({ type: 'text', value: 'Made by Ollie' })
    expect(find('Statement').value).toBe('Send the footage.\nGet the finished video.')
    expect(find('Open starts at')).toMatchObject({ type: 'number', value: '0', unit: 's' })
    expect(find('Close length').value).toBe('2.8')
    // Elements inside the script and the composition root are not parameters.
    expect(params.some((p) => p.key.includes('time:root'))).toBe(false)
  })

  it('writes changed values and leaves everything else as it was', () => {
    const values = { [find('Accent').key]: '#3366ff', [find('Kicker').key]: 'Made by <Ollie> & co', [find('Statement').key]: 'One.\nTwo.', [find('Close length').key]: '3' }
    const { html, missing, errors } = applyParams('index.html', example, params, values)
    expect(errors).toEqual([])
    expect(missing).toEqual([])
    expect(html).toContain('--accent: #3366ff;')
    expect(html).toContain('<p id="kicker">Made by &lt;Ollie&gt; &amp; co</p>')
    expect(html).toContain('<p id="statement">One.<br />Two.</p>')
    expect(html).toMatch(/id="close"[^>]*data-duration="3"/)
    const again = detectParams('index.html', html)
    expect(again.find((p) => p.label === 'Kicker')!.value).toBe('Made by <Ollie> & co')
    // Only the four values changed.
    expect(again.filter((p) => params.find((q) => q.key === p.key)?.value !== p.value)).toHaveLength(4)
  })

  it('refuses values that would break out of their place', () => {
    expect(invalidValue('color', 'red; } body { display: none')).not.toBeNull()
    expect(invalidValue('font', 'Inter"><script>')).not.toBeNull()
    expect(fromProject('compositions/end.html', '../assets/a.png')).toBe('assets/a.png')
    expect(fromProject('compositions/end.html', '../../secret.png')).toBeNull()
    expect(fromProject('index.html', '../secret.png')).toBeNull()
    expect(fromFile('compositions/end.html', 'assets/a.png')).toBe('../assets/a.png')
    expect(invalidValue('media', 'assets/../../x.png')).not.toBeNull()
    expect(invalidValue('media', 'C:/Windows/x.png')).not.toBeNull()
    expect(invalidValue('media', 'assets/images/logo 2.png')).toBeNull()
    expect(invalidValue('number', '1e999')).not.toBeNull()
    const { errors, html } = applyParams('index.html', example, params, { [find('Accent').key]: 'red;}' })
    expect(errors).toHaveLength(1)
    expect(html).toBe(example)
  })

  it('handles data-param names, labels and media', () => {
    const html = `<style>:root{--headline-size: 120px; --fade: 300ms}</style>
      <h2 data-param="title" data-param-label="Headline">Hello</h2>
      <img id="logo" src="assets/images/logo.png" />
      <script>const x = '<p id="fake">no</p>'</script>`
    const ps = detectParams('compositions/end.html', html)
    expect(ps.map((p) => p.label).sort()).toEqual(['Fade', 'Headline', 'Headline size', 'Logo'])
    expect(ps.find((p) => p.label === 'Logo')).toMatchObject({ type: 'media', unit: 'image' })
    const out = applyParams('compositions/end.html', html, ps, {
      [ps.find((p) => p.label === 'Headline size')!.key]: '96', [ps.find((p) => p.label === 'Fade')!.key]: '450',
      [ps.find((p) => p.label === 'Logo')!.key]: 'assets/images/new.png', [ps.find((p) => p.label === 'Headline')!.key]: 'Bye'
    }).html
    expect(out).toContain('--headline-size: 96px;')
    expect(out).toContain('--fade: 450ms')
    expect(out).toContain('src="assets/images/new.png"')
    expect(out).toContain('data-param-label="Headline">Bye</h2>')
    // A value for another file is ignored.
    expect(applyParams('index.html', html, ps, { [ps[0].key]: '1' }).html).toBe(html)
  })

  it('round-trips text', () => {
    expect(decodeText(encodeText('A & B\n<c>'))).toBe('A & B\n<c>')
  })
})

describe('parameters on disk', () => {
  const project = join(sandbox, 'project')
  mkdirSync(join(project, 'compositions'), { recursive: true })
  cpSync('examples/made-by-ollie-ident/index.html', join(project, 'index.html'))
  writeFileSync(join(project, 'compositions', 'end.html'), '<style>:root{--end-bg:#000}</style><p id="cta">Book a call</p><img id="logo" src="../assets/images/logo.png">')

  it('reads every composition file and writes all values or none', () => {
    const params = readParams(project)
    expect(params.some((p) => p.file === 'compositions/end.html' && p.label === 'Cta')).toBe(true)
    const cta = params.find((p) => p.label === 'Cta')!
    const accent = params.find((p) => p.label === 'Accent')!
    const logo = params.find((p) => p.label === 'Logo')!
    // One bad value means nothing is written.
    expect(() => writeParams(project, { [cta.key]: 'Hello', [accent.key]: 'red;}' })).toThrow(/Accent/)
    expect(readFileSync(join(project, 'compositions', 'end.html'), 'utf8')).toContain('Book a call')
    // A media path leaving the project is refused.
    expect(() => writeParams(project, { [logo.key]: '../../outside.png' })).toThrow(/inside the project/)
    const result = writeParams(project, { [cta.key]: 'Hello', [accent.key]: '#123456', 'index.html|text:gone': 'x' })
    expect(result.changed).toBe(2)
    expect(result.missing).toEqual(['text:gone'])
    expect(readFileSync(join(project, 'compositions', 'end.html'), 'utf8')).toContain('<p id="cta">Hello</p>')
    expect(readFileSync(join(project, 'index.html'), 'utf8')).toContain('--accent: #123456;')
  })

  it('stores parameters on a template and writes chosen values into a new project', async () => {
    const library = new Library()
    const template = await library.saveTemplate({ dir: project, name: 'Ident', width: 1080, height: 1920, fps: 30, duration: 6, platform: 'shorts' } as never,
      { name: 'Ident', description: '', tags: [], includeMedia: false })
    expect(template.version).toBe(1)
    expect(template.params.length).toBeGreaterThan(5)
    expect(template.requiredAssets).toContain('assets/images/logo.png')
    // Timing starts switched off; text and colours are on.
    expect(template.params.filter((p) => p.group === 'Timing').every((p) => !p.enabled)).toBe(true)
    const kicker = template.params.find((p) => p.label === 'Kicker')!
    const timing = template.params.find((p) => p.group === 'Timing')!
    const edited = library.updateTemplate(template.id, { category: 'Logo animation', params: [{ key: kicker.key, label: 'Small line', enabled: true }] })
    expect(edited).toMatchObject({ version: 2, category: 'Logo animation' })
    expect(edited.params.find((p) => p.key === kicker.key)!.label).toBe('Small line')

    const fresh = join(sandbox, 'fresh')
    mkdirSync(fresh, { recursive: true })
    // Values for parameters the template does not ask for are ignored.
    await library.applyTemplate(template.id, fresh, { [kicker.key]: 'Made by Sam', [timing.key]: '9' })
    const html = readFileSync(join(fresh, 'index.html'), 'utf8')
    expect(html).toContain('<p id="kicker">Made by Sam</p>')
    expect(html).not.toContain('data-start="9"')
    expect(library.getTemplate(template.id).lastUsedAt).not.toBeNull()
    expect(existsSync(join(dirs.templates, template.id, 'files', 'studio', 'BRIEF.md'))).toBe(false)
  }, 30_000)
})

describe('standard brief', () => {
  it('records what was asked for', () => {
    const text = briefFile({ name: 'Spring launch', client: 'Acme', type: 'Product ad', description: '', brief: 'Show the app', direction: 'Calm', brand: '', platform: 'shorts', width: 1080, height: 1920, fps: 30, duration: 15, deadline: '2026-12-12', price: 400, clientId: '', styleId: '' }, true)
    expect(text).toContain('# Brief: Spring launch')
    expect(text).toContain('- **Canvas:** 1080×1920, 30 fps, 15s')
    expect(text).toContain('- **Price:** £400')
    expect(text).toContain('## Brand guidelines\n_Not given._')
  })
})

describe('keyboard shortcuts', () => {
  const key = (k: string, code: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({ key: k, code, ctrlKey: false, altKey: false, shiftKey: false, ...mods })
  it('names key presses the same way the defaults are written', () => {
    expect(comboOf(key('k', 'KeyK', { ctrlKey: true }))).toBe('Ctrl+K')
    expect(comboOf(key(' ', 'Space'))).toBe('Space')
    expect(comboOf(key('ArrowLeft', 'ArrowLeft', { shiftKey: true }))).toBe('Shift+ArrowLeft')
    expect(comboOf(key('!', 'Digit1', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+1')
    expect(comboOf(key('[', 'BracketLeft', { ctrlKey: true, altKey: true }))).toBe('Ctrl+Alt+[')
    expect(comboOf(key('Control', 'ControlLeft', { ctrlKey: true }))).toBeNull()
    expect(keyLabel('Shift+ArrowRight')).toBe('Shift →')
  })
  it('applies changes and refuses clashes and unsafe keys', () => {
    const map = resolveShortcuts({ marker: 'B' })
    expect(map.marker).toBe('B')
    expect(map.palette).toBe('Ctrl+K')
    expect(shortcutProblem('pause', 'B', map)).toMatch(/Add marker/)
    expect(shortcutProblem('palette', 'P', map)).toMatch(/Ctrl or Alt/)
    expect(shortcutProblem('render', 'Ctrl+C', map)).toMatch(/reserved/)
    // An editor key may not reuse a key that works everywhere.
    expect(shortcutProblem('render', 'Ctrl+K', map)).toMatch(/Command menu/)
    expect(shortcutProblem('render', 'Ctrl+Shift+R', map)).toBeNull()
  })
})

describe('Google Sheets links', () => {
  it('turns share and publish links into CSV downloads', () => {
    expect(sheetCsvUrl('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=42'))
      .toBe('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/export?format=csv&gid=42')
    expect(sheetCsvUrl('https://docs.google.com/spreadsheets/d/e/2PACX-1vQabcdefghijk/pubhtml?gid=0&single=true'))
      .toBe('https://docs.google.com/spreadsheets/d/e/2PACX-1vQabcdefghijk/pub?output=csv&gid=0&single=true')
  })
  it('refuses anything else', () => {
    expect(sheetCsvUrl('http://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit')).toBeNull()
    expect(sheetCsvUrl('https://evil.example/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit')).toBeNull()
    expect(sheetCsvUrl('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit')).toBeNull()
    expect(sheetCsvUrl('not a link')).toBeNull()
    expect(sheetHostAllowed('doc-0s-4c-sheets.googleusercontent.com')).toBe(true)
    expect(sheetHostAllowed('googleusercontent.com.evil.example')).toBe(false)
  })
})

describe('render estimate', () => {
  const start = '2026-11-29T12:00:00.000Z'
  it('waits for enough progress, then extrapolates', () => {
    expect(renderRemaining(3, start, Date.parse(start) + 60_000)).toBeNull()
    expect(renderRemaining(50, start, Date.parse(start) + 5_000)).toBeNull()
    expect(renderRemaining(25, start, Date.parse(start) + 60_000)).toBe(180)
    expect(remainingLabel(180)).toBe('About 3 min left')
    expect(remainingLabel(20)).toBe('Under a minute left')
    expect(remainingLabel(null)).toBe('Estimating time')
  })
})
