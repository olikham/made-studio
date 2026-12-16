/** Pure translation between each official CLI and Made Studio's agent events. */
import type { AgentEvent } from '@shared/types'

/** An event; `live` events are streaming updates that a later event with the same id replaces. */
export type Emit = (event: AgentEvent, live?: boolean) => void

export interface Parser {
  line(raw: string): void
  state: { nativeId: string | null; failed: boolean; billingBlocked: boolean }
}

const clip = (text: string, max = 4000) => (text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters)` : text)

const SAFE_HF = ['lint', 'check', 'timeline', 'snapshot', 'compositions', 'info', 'docs', 'catalog', 'add', 'keyframes', 'audio', 'beats',
  // Local measuring and finishing tools: transcripts, shots and looks, layout, grading and loudness.
  'transcribe', 'measure', 'inspect', 'media-treatment', 'normalize-audio', 'grade-compare', 'compare']
/** Options that would send footage or frames to a cloud service. Deny rules win over the allowed ones. */
const CLOUD_OPTIONS = ['*--engine heygen*', '*--engine=heygen*', '*-e heygen*', '*--describe*']
/**
 * ffmpeg only to synthesise sound (lavfi sources), since no hyperframes command makes any. Never the network, and
 * never -y: checkpoints do not cover audio, so an overwritten file could not be brought back.
 */
const FFMPEG_DENIED = ['*://*', '*http*', '*ftp:*', '*tcp:*', '*udp:*', '*tls:*', '*rtp:*', '*rtmp*', '*srt:*', '* -y *', '* -y']
export const CLAUDE_ALLOWED = [
  ...SAFE_HF.flatMap((c) => [`Bash(hyperframes ${c} *)`, `PowerShell(hyperframes ${c} *)`]),
  'Bash(ffprobe *)', 'PowerShell(ffprobe *)',
  'Bash(ffmpeg -f lavfi *)', 'PowerShell(ffmpeg -f lavfi *)'
]
export const CLAUDE_DENIED = [
  'WebFetch', 'WebSearch', 'Task', 'Agent',
  ...['publish', 'share', 'cloud', 'lambda', 'cloudrun', 'auth', 'upgrade', 'skills', 'render', 'preview', 'feedback']
    .flatMap((c) => [`Bash(hyperframes ${c} *)`, `PowerShell(hyperframes ${c} *)`]),
  ...CLOUD_OPTIONS.flatMap((o) => [`Bash(hyperframes ${o})`, `PowerShell(hyperframes ${o})`]),
  ...FFMPEG_DENIED.flatMap((o) => [`Bash(ffmpeg ${o})`, `PowerShell(ffmpeg ${o})`])
]

export function claudeArgs(o: { model: string; effort: string; resume: string | null; allowed: string[] }): string[] {
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    // Project settings only: user plugins and hooks add tokens and behaviour a video edit does not need.
    '--setting-sources', 'project,local', '--strict-mcp-config',
    '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
    ...(o.model ? ['--model', o.model] : []),
    ...(o.effort ? ['--effort', o.effort] : []),
    ...(o.resume ? ['--resume', o.resume] : []),
    '--allowedTools', ...CLAUDE_ALLOWED, ...o.allowed,
    '--disallowedTools', ...CLAUDE_DENIED.filter((rule) => !o.allowed.includes(rule))
  ]
}

/**
 * `codex exec` has nobody to ask, so it refuses every approval request and warns about it. Saying so up front
 * stops Codex asking; the sandbox still decides what it may touch.
 */
export const CODEX_NO_APPROVALS = ['-c', 'approval_policy="never"']

export function codexArgs(o: { model: string; effort: string; resume: string | null; dir: string; images: string[]; windows: boolean }): string[] {
  return [
    'exec', '--json', '--skip-git-repo-check',
    // The user's global config can pin models the CLI cannot run and loads unrelated MCP servers.
    '--ignore-user-config', '--sandbox', 'workspace-write', '-C', o.dir, ...CODEX_NO_APPROVALS,
    ...(o.windows ? ['-c', 'windows.sandbox="elevated"'] : []),
    ...(o.effort ? ['-c', `model_reasoning_effort="${o.effort}"`] : []),
    ...(o.model ? ['-m', o.model] : []),
    ...(o.resume ? ['resume', o.resume] : []),
    // The "=" form takes exactly one value, so it cannot swallow the trailing "-".
    ...o.images.map((path) => `--image=${path}`),
    // "-" reads the prompt from stdin.
    '-'
  ]
}

/** A permission rule the user may grant after seeing exactly what was blocked. Null = never offered. */
export function suggestRule(tool: string, input: Record<string, unknown>): string | null {
  if (tool === 'WebSearch' || tool === 'WebFetch') return tool
  if (tool !== 'Bash' && tool !== 'PowerShell') return null
  const command = String(input.command ?? '').trim()
  if (!command || /[;&|><`\n]|\$\(/.test(command)) return null
  const words = command.split(/\s+/)
  if (/^(rm|del|rmdir|rd|format|curl|wget|iwr|invoke-webrequest|remove-item|ssh|scp)$/i.test(words[0])) return null
  if (words[0] === 'hyperframes' && ['publish', 'share', 'cloud', 'lambda', 'cloudrun', 'auth'].includes(words[1])) return null
  if (words[0] === 'hyperframes' && /heygen|--describe/i.test(command)) return null
  return `${tool}(${command.slice(0, 200)})`
}

const summarise = (name: string, input: Record<string, unknown>): string => {
  const value = input.file_path ?? input.command ?? input.pattern ?? input.path ?? input.skill ?? input.description ?? input.query
  return value ? String(value).replace(/\s+/g, ' ').slice(0, 220) : name
}

interface Block { type: string; id?: string; name?: string; text?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; is_error?: boolean }

export function claudeParser(emit: Emit): Parser {
  const state = { nativeId: null as string | null, failed: false, billingBlocked: false }
  const tools = new Map<string, { name: string; summary: string }>()
  const streams = new Map<number, { id: string; kind: 'text' | 'thinking'; text: string }>()
  const denied = new Set<string>()
  let message = ''

  const line = (raw: string) => {
    let data: Record<string, any>
    try { data = JSON.parse(raw) } catch { if (raw.trim()) emit({ t: 'log', text: clip(raw, 1000) }); return }
    if (data.parent_tool_use_id) return

    if (data.type === 'system' && data.subtype === 'init') {
      state.nativeId = data.session_id ?? null
      if (data.apiKeySource && data.apiKeySource !== 'none') {
        state.billingBlocked = state.failed = true
        emit({ t: 'error', text: `Stopped: Claude Code is using an API key (${data.apiKeySource}), which bills separately.`, hint: 'Run "claude auth login" with your Claude plan, or remove the API key helper from your Claude settings.' })
      } else emit({ t: 'status', text: `Claude session started · ${data.model} · included in your Claude plan` })
      return
    }
    if (data.type === 'stream_event') {
      const event = data.event
      if (event.type === 'message_start') { message = event.message.id; streams.clear() }
      if (event.type === 'content_block_start' && (event.content_block.type === 'text' || event.content_block.type === 'thinking')) {
        streams.set(event.index, { id: `${message}:${event.index}`, kind: event.content_block.type, text: '' })
      }
      const stream = streams.get(event.index)
      if (event.type === 'content_block_delta' && stream) {
        const delta = event.delta.text ?? event.delta.thinking
        if (delta) { stream.text += delta; emit({ t: stream.kind, id: stream.id, text: stream.text }, true) }
      }
      if (event.type === 'content_block_stop' && stream?.text) emit({ t: stream.kind, id: stream.id, text: stream.text })
      return
    }
    if (data.type === 'assistant') {
      for (const block of (data.message.content ?? []) as Block[]) {
        if (block.type !== 'tool_use') continue
        const info = { name: block.name!, summary: summarise(block.name!, block.input ?? {}) }
        tools.set(block.id!, info)
        emit({ t: 'tool', id: block.id!, ...info, status: 'running' })
      }
      return
    }
    if (data.type === 'user' && Array.isArray(data.message?.content)) {
      for (const block of data.message.content as Block[]) {
        if (block.type !== 'tool_result') continue
        const info = tools.get(block.tool_use_id!)
        if (!info) continue
        const output = typeof block.content === 'string' ? block.content
          : Array.isArray(block.content) ? block.content.map((c: any) => c.text ?? `[${c.type}]`).join('\n') : ''
        const blocked = block.is_error && /permission/i.test(output) && /denied/i.test(output)
        emit({ t: 'tool', id: block.tool_use_id!, ...info, status: blocked ? 'denied' : block.is_error ? 'error' : 'ok', output: clip(output) })
      }
      return
    }
    if (data.type === 'rate_limit_event') {
      const windows = data.rate_limit_info?.unifiedWindows
      if (windows) {
        const names: Record<string, string> = { five_hour: '5-hour', seven_day: 'Weekly' }
        emit({ t: 'limits', windows: Object.entries<any>(windows).map(([k, v]) => ({ key: k, label: names[k] ?? k, used: v.utilization, resetsAt: v.resetsAt })) })
      }
      return
    }
    if (data.type === 'result') {
      for (const d of data.permission_denials ?? []) {
        const rule = suggestRule(d.tool_name, d.tool_input ?? {})
        const detail = summarise(d.tool_name, d.tool_input ?? {})
        if (rule && !denied.has(rule)) { denied.add(rule); emit({ t: 'denied', id: d.tool_use_id, tool: d.tool_name, detail, rule }) }
      }
      const u = data.usage ?? {}
      emit({ t: 'usage', input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0 })
      if (data.is_error || (data.subtype && data.subtype !== 'success')) {
        state.failed = true
        const text = String(data.result ?? data.errors?.join('\n') ?? data.subtype)
        emit({ t: 'error', text: clip(text, 1500), hint: authHint('claude', text) })
      }
    }
  }
  return { line, state }
}

export const signInFailure = (text: string): boolean => /not logged in|invalid api key|authentication|unauthori[sz]ed|401|\/login|oauth/i.test(text)

export function authHint(agent: 'claude' | 'codex', text: string): string | undefined {
  if (signInFailure(text)) {
    return 'Sign this editor in again in Settings › Editors (or, for this computer’s own sign-in, run "' + (agent === 'claude' ? 'claude auth login' : 'codex login') + '" in a terminal), then retry.'
  }
  if (/model.*(not supported|not found|not available)|model_not/i.test(text)) return 'Choose a different model in the agent selector.'
  if (/rate limit|usage limit|quota/i.test(text)) return 'This account reached its plan limit. Switch to another editor, wait for the reset, or use manual handoff.'
  return undefined
}

export function codexParser(emit: Emit): Parser {
  const state = { nativeId: null as string | null, failed: false, billingBlocked: false }
  const failure = (text: string) => {
    let message = text
    try { message = JSON.parse(text).error?.message ?? text } catch { /* plain text */ }
    if (!state.failed) emit({ t: 'error', text: clip(message, 1500), hint: authHint('codex', message) })
    state.failed = true
  }
  const line = (raw: string) => {
    let data: Record<string, any>
    try { data = JSON.parse(raw) } catch { if (raw.trim()) emit({ t: 'log', text: clip(raw, 1000) }); return }
    if (data.type === 'thread.started') {
      state.nativeId = data.thread_id
      emit({ t: 'status', text: 'Codex session started · included in your ChatGPT plan' })
    } else if (data.type === 'turn.completed') {
      const u = data.usage ?? {}
      emit({ t: 'usage', input: (u.input_tokens ?? 0) - (u.cached_input_tokens ?? 0), output: u.output_tokens ?? 0, cached: u.cached_input_tokens ?? 0 })
    } else if (data.type === 'turn.failed') failure(String(data.error?.message ?? 'The turn failed.'))
    // Codex says it is reconnecting in the same way, and then carries on.
    else if (data.type === 'error' && /^Reconnecting/.test(String(data.message))) emit({ t: 'log', text: clip(String(data.message), 400) })
    else if (data.type === 'error') failure(String(data.message))
    else if (String(data.type).startsWith('item.')) {
      const item = data.item
      const done = data.type === 'item.completed'
      const id = `${state.nativeId}:${item.id}`
      if (item.type === 'agent_message') emit({ t: 'text', id, text: item.text ?? '' }, !done)
      else if (item.type === 'reasoning') emit({ t: 'thinking', id, text: item.text ?? '' }, !done)
      else if (item.type === 'command_execution') {
        const command = String(item.command).replace(/^"[^"]*powershell\.exe"\s+-Command\s+/i, '')
        const status = !done ? 'running' : item.exit_code === 0 ? 'ok' : item.status === 'declined' ? 'denied' : 'error'
        emit({ t: 'tool', id, name: 'Command', summary: command.slice(0, 220), status, output: clip(item.aggregated_output ?? '') }, !done)
      } else if (item.type === 'file_change') {
        const summary = (item.changes ?? []).map((c: any) => `${c.kind} ${c.path}`).join(', ')
        emit({ t: 'tool', id, name: 'Edit', summary: summary.slice(0, 220), status: !done ? 'running' : item.status === 'failed' ? 'error' : 'ok' }, !done)
      } else if (item.type === 'mcp_tool_call' || item.type === 'web_search') {
        emit({ t: 'tool', id, name: item.type === 'web_search' ? 'Web search' : String(item.tool), summary: String(item.query ?? item.server ?? ''), status: done ? 'ok' : 'running' }, !done)
      } else if (item.type === 'todo_list') {
        emit({ t: 'tool', id, name: 'Plan', summary: (item.items ?? []).map((i: any) => `${i.completed ? '✓' : '•'} ${i.text}`).join('  '), status: done ? 'ok' : 'running' }, !done)
      } else if (item.type === 'error') emit({ t: 'log', text: String(item.message) })
    }
  }
  return { line, state }
}
