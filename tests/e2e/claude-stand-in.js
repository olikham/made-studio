/** A stand-in for Claude Code that trains styles: signed in, "looks" at a few pictures, and answers by the prompt it gets. */
import { appendFileSync } from 'node:fs'

const args = process.argv.slice(2)
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', email: 'stand-in@example.com' }))
  process.exit(0)
}
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ args, cwd: process.cwd(), prompt })}\n`)
const say = (o) => console.log(JSON.stringify(o))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const guide = {
  summary: 'A fast kinetic ad on deep blue, with one bright payoff.',
  pacing: '- Open on colour, first cut at 1.0s\n- Cut every 1.0–1.5s\n- Hold the payoff for at least 1s',
  typography: '- Heavy grotesk sans, sentence case\n- Headline at 9% of the frame height, centred',
  colour: '- Background #1D3557\n- Light scenes #F1FAEE\n- One accent, #E63946, under 5% of the frame',
  motion: '- Hard cuts only, no dissolves\n- Elements settle in 8–10 frames, ease-out',
  sound: '- Cuts land on the beat\n- About -14 LUFS',
  captions: 'No captions.', dos: '- End on the payoff', donts: '- No spins or bounces\n- No more than one accent colour'
}
const answer = prompt.includes('has now answered your questions')
  ? { guide: { ...guide, sound: `${guide.sound}\n- Minimal house, 120–126 bpm` }, changes: [{ part: 'sound', why: 'You chose the music' }] }
  : prompt.includes('## The style so far')
    ? { guide: { ...guide, pacing: '- Open on colour, first cut at 0.6s\n- Cut every 0.6–0.9s\n- Hold the payoff for at least 1s', motion: '- Training tried to change this' }, changes: [{ part: 'pacing', why: 'The new reference cuts faster' }], questions: [] }
    : { guide, questions: [
        { part: 'sound', question: 'What music should these videos use?', options: ['Minimal house', 'Hip hop', 'No music'] },
        { part: 'dos', question: 'Should every video end on a logo?', options: ['Always', 'Only ads', 'Never'] }] }

say({ type: 'system', subtype: 'init', session_id: 'stand-in', model: 'stand-in', apiKeySource: 'none' })
for (let i = 0; i < 3; i++) {
  if (args.includes('Read')) say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${i}`, name: 'Read', input: { file_path: `picture-${i}.jpg` } }] } })
  await wait(700)
}
say({ type: 'result', subtype: 'success', is_error: false, result: `\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``, usage: { input_tokens: 1, output_tokens: 1 } })
