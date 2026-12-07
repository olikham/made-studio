// A stand-in for the Codex CLI, for end-to-end tests of the edit runner without any AI or network.
// `login status` says it is signed in with ChatGPT, `debug models` lists one model, `app-server` exits,
// and `exec` makes one real edit to index.html in the folder given with -C, printing Codex's JSON events.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const say = (event) => process.stdout.write(`${JSON.stringify(event)}\n`)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

if (args[0] === 'login' && args[1] === 'status') {
  console.log('Logged in using ChatGPT')
} else if (args[0] === 'debug' && args[1] === 'models') {
  console.log(JSON.stringify({ models: [{ slug: 'fake-model', display_name: 'Fake model', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }] }] }))
} else if (args[0] === 'exec') {
  const dir = args[args.indexOf('-C') + 1]
  let prompt = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) prompt += chunk
  say({ type: 'thread.started', thread_id: '00000000-0000-4000-8000-00000000fa4e' })
  await wait(300)
  const index = join(dir, 'index.html')
  const html = readFileSync(index, 'utf8')
  const stamp = `Edited ${Date.now() % 100000}`
  writeFileSync(index, html.replace(/(<h1 id="title"[^>]*>)[^<]*(<\/h1>)/, `$1${stamp}$2`))
  say({ type: 'item.completed', item: { id: 'item_1', type: 'file_change', status: 'completed', changes: [{ kind: 'update', path: index }] } })
  say({ type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: `Changed the title to "${stamp}". (${prompt.length} characters of instructions read.)` } })
  say({ type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 5 } })
}
process.exit(0)
