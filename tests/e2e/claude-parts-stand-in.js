/** A stand-in for Claude Code in the Parts library. While the file FAKE_CLAUDE_SPENT names is there, its limit is reached. */
import { appendFileSync, existsSync } from 'node:fs'
import { answerTo } from './parts-answers.js'

const args = process.argv.slice(2)
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', email: 'stand-in@example.com' }))
  process.exit(0)
}
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
const say = (o) => console.log(JSON.stringify(o))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

say({ type: 'system', subtype: 'init', session_id: 'stand-in', model: 'stand-in', apiKeySource: 'none' })
if (existsSync(process.env.FAKE_CLAUDE_SPENT ?? '')) {
  say({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 1, resetsAt: Math.round(Date.now() / 1000) + 3 * 3600 } } } })
  say({ type: 'result', subtype: 'success', is_error: true, result: 'You have hit your session limit' })
  process.exit(1)
}
const { kind, text } = answerTo(prompt)
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ kind, args, cwd: process.cwd(), prompt })}\n`)
await wait(kind === 'rebuild' ? 2500 : 600)
say({ type: 'result', subtype: 'success', is_error: false, result: text, usage: { input_tokens: 1, output_tokens: 1 } })
