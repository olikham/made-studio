import { join, parse } from 'node:path'
import { z } from 'zod'
import { FORMATS, type FormatId, type Settings } from '@shared/types'
import type { Database } from './db'
import { defaultRoot } from './env'

const formatIds = Object.keys(FORMATS) as [FormatId, ...FormatId[]]
const identifier = z.string().max(80).regex(/^[\w.\-\[\]]*$/, 'Letters, numbers, dots and dashes only')

export const settingsSchema = z.object({
  projectsRoot: z.string().min(3),
  exportsDir: z.string().min(3),
  // A custom path must still point at something named like the tool it replaces.
  claudePath: z.string().refine((p) => !p || /claude[^\\/]*$/i.test(p), 'The Claude path must point to the claude program.'),
  codexPath: z.string().refine((p) => !p || /codex[^\\/]*$/i.test(p), 'The Codex path must point to the codex program.'),
  defaultAgent: z.enum(['claude', 'codex', 'manual']),
  claudeModel: identifier,
  claudeEffort: identifier,
  codexModel: identifier,
  codexEffort: identifier,
  defaultFormat: z.enum(formatIds),
  defaultFps: z.number().int().min(1).max(120),
  defaultDuration: z.number().min(1).max(3600),
  renderQuality: z.enum(['draft', 'looks', 'delivery']),
  renderGpu: z.boolean(),
  renderConcurrency: z.number().int().min(1).max(2),
  theme: z.enum(['dark', 'light']),
  accent: z.enum(['amber', 'azure', 'jade', 'coral', 'steel']),
  businessName: z.string().max(80),
  decemberProfitTarget: z.number().min(0).max(10_000_000),
  monthlyProfitGoal: z.number().min(0).max(10_000_000),
  monthlyRevenueGoal: z.number().min(0).max(10_000_000),
  /** GBP per unit, entered by the user, used only to compare listing budgets. */
  rates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive().max(100_000)),
  businessEmail: z.string().max(200),
  businessWebsite: z.string().max(300),
  linkLargeMedia: z.boolean(),
  notifications: z.boolean(),
  libraryDir: z.string(),
  defaultEditor: z.string().max(40),
  consent: z.object({ claude: z.boolean(), codex: z.boolean() })
})

export function defaults(): Settings {
  return {
    projectsRoot: defaultRoot,
    exportsDir: join(parse(defaultRoot).dir, 'Made Studio Exports'),
    claudePath: '',
    codexPath: '',
    defaultAgent: 'claude',
    claudeModel: 'sonnet',
    claudeEffort: 'medium',
    codexModel: '',
    codexEffort: 'medium',
    defaultFormat: 'shorts',
    defaultFps: 30,
    defaultDuration: 15,
    renderQuality: 'delivery',
    renderGpu: false,
    renderConcurrency: 1,
    theme: 'dark',
    accent: 'amber',
    businessName: 'Made by Ollie',
    decemberProfitTarget: 2000,
    monthlyProfitGoal: 0,
    monthlyRevenueGoal: 0,
    rates: {},
    businessEmail: '',
    businessWebsite: '',
    linkLargeMedia: false,
    notifications: true,
    libraryDir: join(parse(defaultRoot).dir, 'Made Studio Library'),
    defaultEditor: '',
    consent: { claude: false, codex: false }
  }
}

export class SettingsStore {
  constructor(private db: Database) {}
  get(): Settings {
    const result: Record<string, unknown> = { ...defaults() }
    for (const row of this.db.all<{ key: string; value: string }>('SELECT * FROM settings')) {
      const field = settingsSchema.shape[row.key as keyof Settings]
      if (!field) continue
      try {
        const parsed = field.safeParse(JSON.parse(row.value))
        if (parsed.success) result[row.key] = parsed.data
      } catch {
        /* a corrupt value falls back to the default */
      }
    }
    return result as unknown as Settings
  }
  set(patch: Partial<Settings>): Settings {
    const valid = settingsSchema.partial().parse(patch)
    for (const [key, value] of Object.entries(valid)) {
      if (value === undefined) continue
      this.db.run(
        'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key, JSON.stringify(value)
      )
    }
    return this.get()
  }
}
