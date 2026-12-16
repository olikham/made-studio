/** A stand-in for Claude Code that splits a reference, rebuilds its pieces as real scenes, learns a part and makes samples. */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', email: 'stand-in@example.com' }))
  process.exit(0)
}
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
const say = (o) => console.log(JSON.stringify(o))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** Puts a scene into the starter the app left, as Claude is told to. */
function build(file, { css, body, motion, duration }) {
  let html = readFileSync(file, 'utf8')
  // Blur is slow and these scenes do not need it.
  html = html.replace(' data-motion-blur="on" data-motion-blur-events="on"', '').replace('/* your styles */', css).replace('<!-- your layers -->', body).replace('// your animation', motion)
  if (duration) html = html.replace(/data-duration="[^"]+"/, `data-duration="${duration}"`).replace(/tl\.set\(\{\}, \{\}, [^)]+\)/, `tl.set({}, {}, ${duration})`)
  writeFileSync(file, html)
}

const faults = { moves: [], fontNote: '', faults: [] }
let kind = 'unknown', answer = {}
if (prompt.includes('First choose what to measure')) {
  kind = 'tracks'
  answer = { tracks: [{ name: 'box', frame: 5, box: { x: 60, y: 130, w: 160, h: 100 } }] }
} else if (prompt.includes('Rebuild this animation as code')) {
  kind = 'rebuild'
  const white = prompt.includes('white box')
  build('rebuild/index.html', white
    ? { css: '#root{background:#1d3557}#box{position:absolute;left:60px;top:140px;width:120px;height:80px;background:#fff}', body: '<div id="box"></div>', motion: "tl.to('#box', { x: 360, duration: 2, ease: 'none' }, 0)" }
    : { css: '#root{background:#7b1e28}#box{position:absolute;left:100px;top:20px;width:80px;height:80px;background:#ffd166}', body: '<div id="box"></div>', motion: "tl.to('#box', { y: 240, duration: 2, ease: 'none' }, 0)" })
  answer = { ...faults, moves: [{ name: 'slide', value: white ? 2 : 1.6, unit: 's' }], fontNote: white ? '' : 'Inter in place of a rounder sans' }
} else if (prompt.includes('Your rebuild of')) {
  kind = 'correct'
  answer = { ...faults, moves: [{ name: 'slide', value: prompt.includes('white box') ? 2 : 1.6, unit: 's' }] }
} else if (prompt.includes('Work out what makes it that kind')) {
  kind = 'learn'
  answer = {
    always: ['One shape crosses the frame in a single move', 'The background stays still'],
    options: [{ moment: 'Arriving', ways: ['Slides across', 'Drops from the top'] }, { moment: 'Leaving', ways: ['Keeps going', 'Stops and fades'] }],
    quality: ['One thing moves at a time'], ranges: [{ name: 'Crossing the frame', from: [{ example: 'E1', move: 'slide' }, { example: 'E2', move: 'slide' }] }],
    slots: [{ name: 'Label', kind: 'text', min: 2, max: 20 }], starts: ['On colour'], ends: ['On the shape at rest']
  }
} else if (prompt.includes('which is set up and waiting')) {
  kind = 'sample'
  const n = /samples\/(\d)\/index\.html/.exec(prompt)[1], second = prompt.includes('Slower please')
  build(`samples/${n}/index.html`, n === '1'
    ? { duration: 3, css: '#root{background:#101418;color:#fff;font:600 120px Inter}#a{position:absolute;left:200px;top:120px}#b{position:absolute;right:160px;bottom:140px;width:300px;height:300px;border-radius:50%;background:#5aa9e6}', body: '<div id="a">Harbour notes</div><div id="b"></div>', motion: "tl.from('#b', { scale: 0.2, duration: 0.9, ease: 'power3.out' }, 1.1)" }
    : { duration: 3, css: '#root{background:#f4efe6;color:#1a1a1a;font:600 110px Inter}#a{position:absolute;left:760px;bottom:120px}#b{position:absolute;left:120px;top:100px;width:420px;height:880px;background:#1f6f5c}', body: '<div id="a">Orchard plans</div><div id="b"></div>', motion: "tl.from('#b', { x: -700, duration: 0.5, ease: 'power3.out' }, 0.2).from('#a', { x: 300, duration: 0.6, ease: 'power3.out' }, 1.8)" })
  answer = { name: `${n === '1' ? 'Growing circle' : 'Sliding panel'}${second ? ', slower' : ''}`, idea: n === '1' ? 'A circle grows in the corner under a title.' : 'A panel slides in, then its title follows.', faults: [] }
} else if (prompt.includes('Judge it as a demanding client')) {
  kind = 'fix'
  answer = { name: '', idea: '', faults: [] }
} else if (prompt.includes('List every separate animation')) {
  kind = 'split'
  const piece = (start, end, what) => ({ start, end, what, part: null, newPart: { name: 'Crossing shape', category: 'Motion graphics' } })
  answer = { pieces: [piece(0, 2, 'A white box slides right'), piece(2, 4, 'A yellow box drops'), piece(4, 6, 'A bar grows')] }
}
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ kind, args, cwd: process.cwd(), prompt })}\n`)
say({ type: 'system', subtype: 'init', session_id: 'stand-in', model: 'stand-in', apiKeySource: 'none' })
await wait(kind === 'rebuild' ? 2500 : 600)
say({ type: 'result', subtype: 'success', is_error: false, result: `\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``, usage: { input_tokens: 1, output_tokens: 1 } })
