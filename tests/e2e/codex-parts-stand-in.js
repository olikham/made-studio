/** A stand-in for the Codex CLI in the Parts library: signed in with ChatGPT, and as strict as the real one about what it may switch off. */
import { appendFileSync, existsSync } from 'node:fs'
import { answerTo } from './parts-answers.js'

const args = process.argv.slice(2), FEATURES = ['shell_tool', 'view_image', 'apps', 'plugins', 'multi_agent']
const say = (o) => console.log(JSON.stringify(o))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
if (args[0] === 'login') console.log('Logged in using ChatGPT')
else if (args[0] === 'features') console.log(FEATURES.map((f) => `${f}  stable  true`).join('\n'))
else if (args[0] === 'debug') console.log(JSON.stringify({ models: [] }))
else if (args.includes('exec')) {
  const off = args.flatMap((x, i) => (x === '--disable' ? [args[i + 1]] : [])), unknown = off.find((f) => !FEATURES.includes(f))
  const images = args.filter((x) => x.startsWith('--image=')).map((x) => x.slice(8)), gone = images.find((f) => !existsSync(f))
  if (unknown || gone) { console.error(unknown ? `Unknown feature flag: ${unknown}` : `No such picture: ${gone}`); process.exit(1) }
  let prompt = ''
  for await (const chunk of process.stdin) prompt += chunk
  process.chdir(args[args.indexOf('-C') + 1])
  const { kind, text } = answerTo(prompt)
  if (process.env.FAKE_CODEX_LOG) appendFileSync(process.env.FAKE_CODEX_LOG, `${JSON.stringify({ kind, args, off, images, cwd: process.cwd(), prompt })}\n`)
  say({ type: 'thread.started', thread_id: '00000000-0000-4000-8000-00000000fa4e' })
  await wait(kind === 'rebuild' ? 2500 : 600)
  say({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text } })
  say({ type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } })
}
