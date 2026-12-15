/** The web browsers installed on this computer, so a sign-in can open in the one you choose. */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { shell } from 'electron'
import type { BrowserChoice } from '@shared/types'
import { run } from './proc'

export interface InstalledBrowser extends BrowserChoice { file: string | null }

const CLIENTS = 'SOFTWARE\\Clients\\StartMenuInternet'
const USER_CHOICE = 'HKCU\\SOFTWARE\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice'
/** Stands in for whatever Windows opens links with, when that browser is not one we recognise. */
const SYSTEM: InstalledBrowser = { id: 'default', name: 'Default browser', isDefault: true, file: null }

/** Pure: `reg query /s` output as key → [value name, data] pairs. */
function readRegistry(text: string): Map<string, [string, string][]> {
  const keys = new Map<string, [string, string][]>()
  let values: [string, string][] = []
  for (const line of text.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) keys.set(line.trim(), (values = []))
    const value = /^\s+(.+?)\s{4}REG_(?:EXPAND_)?SZ\s{4}(.*)$/.exec(line)
    if (value) values.push([value[1], value[2].trim()])
  }
  return keys
}

/** Pure: the browsers in Windows' own list, the default one first. `choice` is the https UserChoice key. */
export function readBrowsers(clients: string, choice: string, exists: (file: string) => boolean): InstalledBrowser[] {
  const keys = readRegistry(clients)
  const progId = [...readRegistry(choice).values()].flat().find(([name]) => name === 'ProgId')?.[1]
  const found: InstalledBrowser[] = []
  for (const [key, values] of keys) {
    const id = /\\StartMenuInternet\\([^\\]+)$/i.exec(key)?.[1]
    if (!id || /^iexplore/i.test(id)) continue
    const under = (path: string) => [...keys].find(([k]) => k.toLowerCase() === `${key}\\${path}`.toLowerCase())?.[1] ?? []
    const command = (under('shell\\open\\command')[0]?.[1] ?? '').replace(/%([^%]+)%/g, (all, name) => process.env[name] ?? all)
    const file = /^"([^"]+)"/.exec(command)?.[1] ?? /^(.+?\.exe)\b/i.exec(command)?.[1]
    if (!file || !exists(file)) continue
    if (found.some((b) => b.id === id || b.file!.toLowerCase() === file.toLowerCase())) continue
    const handles = under('Capabilities\\URLAssociations').find(([name]) => name.toLowerCase() === 'https')?.[1]
    found.push({ id, name: (values[0]?.[1] || id).replace(/\s+Stable$/, ''), isDefault: !!progId && handles === progId, file })
  }
  found.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name))
  return found[0]?.isDefault ? found : [SYSTEM, ...found]
}

export async function listBrowsers(): Promise<InstalledBrowser[]> {
  if (process.platform !== 'win32') return [SYSTEM]
  const query = (...args: string[]) => run('reg', ['query', ...args], { timeoutMs: 5_000 }).then((r) => r.stdout, () => '')
  // Per-user installs first, so they win over a machine-wide copy of the same browser.
  const [user, machine, choice] = await Promise.all([query(`HKCU\\${CLIENTS}`, '/s'), query(`HKLM\\${CLIENTS}`, '/s'), query(USER_CHOICE)])
  return readBrowsers(`${user}\n${machine}`, choice, existsSync)
}

/** Open a web link in one browser. The program comes from Windows' list, never from the caller. */
export async function openInBrowser(browser: InstalledBrowser, url: string): Promise<void> {
  if (!/^https:\/\//.test(url)) throw new Error('Only secure web links can be opened.')
  const { file } = browser
  if (!file) return shell.openExternal(url)
  await new Promise<void>((resolve, reject) => {
    const child = spawn(file, [url], { detached: true, stdio: 'ignore', shell: false })
    child.once('error', () => reject(new Error(`${browser.name} could not be opened. Choose another browser.`)))
    child.once('spawn', () => { child.unref(); resolve() })
  })
}
