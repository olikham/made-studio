/**
 * ChatGPT's normal browser sign-in, run by Codex's official app-server. Codex hands over the link and
 * finishes the sign-in on its own local callback, so Made Studio never sees the password or tokens.
 * Unlike `codex login` it does not open a browser itself, and unlike a device code it needs no
 * permission from a workspace admin.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { dirs } from '../env'
import { childEnv, killTree } from '../proc'
import type { Command, Home } from './detect'

/** Pure: the ChatGPT sign-in link, if it is one we are willing to open. */
export function readChatGptUrl(raw: unknown): string | null {
  try {
    const url = new URL(String(raw))
    return url.protocol === 'https:' && url.hostname === 'auth.openai.com' ? url.href : null
  } catch {
    return null
  }
}

/** Resolves once the account is signed in. `onUrl` opens the link; if it fails, so does the sign-in. */
export function codexSignIn(
  command: Command, home: Home, onSpawn: (child: ChildProcess) => void, onUrl: (url: string) => Promise<void>, timeoutMs = 15 * 60_000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.file, [...command.prefix, 'app-server'], { env: childEnv(home), windowsHide: true, shell: false, cwd: dirs.temp })
    let buffer = ''
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      killTree(child)
      if (error) reject(error)
      else resolve()
    }
    const timer = setTimeout(() => finish(new Error(`Sign-in timed out after ${Math.round(timeoutMs / 60_000)} minutes.`)), timeoutMs)
    const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    child.on('error', (error) => finish(error))
    child.on('close', () => finish(new Error('Codex closed before the sign-in finished.')))
    child.stdin.on('error', () => {})
    child.stderr.resume()
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        let message: any
        try { message = JSON.parse(line) } catch { continue }
        if ((message.id === 1 || message.id === 2) && message.error) {
          return finish(new Error(String(message.error.message ?? 'Codex could not start the sign-in.')))
        }
        if (message.id === 1) {
          send({ method: 'initialized' })
          send({ id: 2, method: 'account/login/start', params: { type: 'chatgpt' } })
        } else if (message.id === 2) {
          const url = readChatGptUrl(message.result?.authUrl)
          if (!url) return finish(new Error('Codex did not give a ChatGPT sign-in link. Update Codex and try again.'))
          onUrl(url).catch(finish)
        } else if (message.method === 'account/login/completed') {
          finish(message.params?.success ? undefined : new Error(String(message.params?.error || 'Sign-in did not finish.')))
        }
      }
    })
    onSpawn(child)
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'made-studio', version: '0.1.0' } } })
  })
}
