/** A stand-in for Claude Code in Compose. It builds a small real scene in the folder it is given. */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fill, refit } from './scene-fixtures.js'

const args = process.argv.slice(2)
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', email: 'stand-in@example.com' }))
  process.exit(0)
}
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
const say = (o) => console.log(JSON.stringify(o))
say({ type: 'system', subtype: 'init', session_id: 'stand-in', model: 'stand-in', apiKeySource: 'none' })
if (existsSync(process.env.FAKE_CLAUDE_SPENT ?? '')) {
  say({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 1, resetsAt: Math.round(Date.now() / 1000) + 3 * 3600 } } } })
  say({ type: 'result', subtype: 'success', is_error: true, result: 'You have hit your session limit' })
  process.exit(1)
}
const kind = prompt.includes('wants one change') ? 'change' : prompt.includes('is one finished scene') ? 'fit' : prompt.startsWith('You are a senior motion designer') ? 'build' : 'look'
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ kind, args, cwd: process.cwd(), prompt })}\n`)
const page = readFileSync('index.html', 'utf8')
if (kind === 'build') {
  const scene = /"Number count"/.test(prompt) ? ['number', { figure: '12', caption: 'apps, one place' }] : /"Prompt box"/.test(prompt) ? ['prompt', { ask: 'Book the room' }] : ['words', { headline: 'Your day,', ending: prompt.includes('A different version') ? 'calmer' : 'sorted' }]
  writeFileSync('index.html', fill(page, ...scene))
} else if (kind === 'fit') writeFileSync('index.html', refit(page))
else if (kind === 'change') writeFileSync('index.html', page.replace('#root{--u', '/* changed */#root{--u'))
await new Promise((r) => setTimeout(r, kind === 'build' || kind === 'fit' ? 2500 : 300))
say({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify({ name: 'Stand-in', idea: 'Words rise into place', faults: [] }), usage: { input_tokens: 1, output_tokens: 1 } })
