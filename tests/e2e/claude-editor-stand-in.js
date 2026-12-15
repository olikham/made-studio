/** A stand-in for Claude Code that edits: first a barely moving title, then, sent back with a review, shapes that cross the whole frame. */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', email: 'stand-in@example.com' }))
  process.exit(0)
}
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
const context = existsSync('PROJECT_CONTEXT.md') ? readFileSync('PROJECT_CONTEXT.md', 'utf8') : ''
appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ prompt, context })}\n`)
const say = (o) => console.log(JSON.stringify(o))

const MARK = '/* stand-in motion */'
const bold = prompt.includes('far weaker than the references')
const motion = bold
  ? `for (let i = 0; i < 12; i++) tl.fromTo(i % 2 ? '#b' : '#a', { xPercent: -110 }, { xPercent: 110, duration: 1, ease: 'sine.inOut' }, i * 0.5);`
  : `tl.fromTo('#title', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }, 0);`
let html = readFileSync('index.html', 'utf8')
if (!html.includes('id="a"')) html = html.replace(/(<h1 id="title")/, '<div id="a" style="position:absolute;inset:0;background:#e63946;transform:translateX(-110%)"></div><div id="b" style="position:absolute;inset:0;background:#f1faee;transform:translateX(-110%)"></div>\n      $1')
html = html.replace(/\n.*\/\* stand-in motion \*\/.*\n/, '\n').replace(/(const tl = gsap\.timeline\([^\n]*\n)/, `$1      ${MARK} ${motion}\n`)
writeFileSync('index.html', html)

say({ type: 'system', subtype: 'init', session_id: 'stand-in', model: 'stand-in', apiKeySource: 'none' })
say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: 'index.html' } }] } })
say({ type: 'result', subtype: 'success', is_error: false, session_id: 'stand-in', result: bold ? 'Rebuilt it with full-frame wipes.' : 'Made the first cut.', usage: { input_tokens: 1, output_tokens: 1 } })
