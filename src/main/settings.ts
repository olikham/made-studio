import { join, parse } from 'node:path'
import { z } from 'zod'
import { FORMATS, type FormatId, type Settings } from '@shared/types'
import type { Database } from './db'
import { defaultRoot } from './env'
import { sheetCsvUrl } from '@shared/sheets'
import { DEFAULT_PROFILE, SEGMENTS } from '@shared/outreach'
import { DEFAULT_RATE_CARD, packageSchema } from '@shared/proposals'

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
  businessTools: z.boolean(),
  businessName: z.string().max(80),
  nameAsked: z.boolean(),
  decemberProfitTarget: z.number().min(0).max(10_000_000),
  monthlyProfitGoal: z.number().min(0).max(10_000_000),
  monthlyRevenueGoal: z.number().min(0).max(10_000_000),
  /** GBP per unit, entered by the user, used only to compare listing budgets. */
  rates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive().max(100_000)),
  /** Hours a week for client work, for the capacity view (W7). */
  weeklyHours: z.number().min(1).max(100),
  /** What a job takes before three of its kind have been measured. */
  defaultJobHours: z.number().min(0.5).max(200),
  businessEmail: z.string().max(200),
  businessWebsite: z.string().max(300),
  businessAddress: z.string().max(600),
  paymentDetails: z.string().max(1000),
  invoiceFooter: z.string().max(600),
  /** A Google Sheets link to read prospects from. Read only. */
  sheetsUrl: z.string().max(600).refine((v) => !v || sheetCsvUrl(v) !== null, 'Paste a Google Sheets link.'),
  outreach: z.object({
    idealClient: z.string().max(600),
    segments: z.array(z.enum(SEGMENTS)).max(SEGMENTS.length),
    offer: z.string().max(600),
    firstProject: z.string().max(600),
    price: z.number().min(0).max(1_000_000),
    proof: z.string().max(2000),
    weeklyTarget: z.number().int().min(0).max(500)
  }),
  /** Standard packages and terms that new proposals start from. */
  rateCard: z.object({
    packages: z.array(packageSchema).min(1).max(4),
    deposit: z.number().min(0).max(100),
    validDays: z.number().int().min(1).max(120)
  }),
  linkLargeMedia: z.boolean(),
  notifications: z.boolean(),
  notifyAgents: z.boolean(),
  notifyReminders: z.boolean(),
  automation: z.object({ checkAfterEdit: z.boolean(), draftRender: z.boolean(), briefFile: z.boolean(), reminders: z.boolean(), reviewRound: z.boolean().default(true) }),
  backupKeep: z.number().int().min(1).max(90),
  /** Only keys that differ from the defaults. */
  shortcuts: z.record(z.string().max(40), z.string().max(40)),
  /** Reminder ids already notified, with the day, so each is shown once a day. */
  remindedOn: z.record(z.string().max(80), z.string().max(10)),
  libraryDir: z.string(),
  archiveDir: z.string().min(3),
  defaultEditor: z.string().max(40),
  /** The editor last chosen for each action, by the names in shared/routing.ts. */
  editorFor: z.record(z.string().max(40), z.string().max(40)),
  consent: z.object({ claude: z.boolean(), codex: z.boolean() }),
  houseSkills: z.array(z.string().max(80)).max(40).nullable()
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
    // A new install starts with neither; existing data gets both from the last migration in db.ts.
    businessTools: false,
    businessName: '',
    nameAsked: false,
    decemberProfitTarget: 2000,
    monthlyProfitGoal: 0,
    monthlyRevenueGoal: 0,
    rates: {},
    weeklyHours: 30,
    defaultJobHours: 8,
    businessEmail: '',
    businessWebsite: '',
    businessAddress: '',
    paymentDetails: '',
    invoiceFooter: '',
    sheetsUrl: '',
    outreach: DEFAULT_PROFILE,
    rateCard: DEFAULT_RATE_CARD,
    linkLargeMedia: false,
    notifications: true,
    notifyAgents: true,
    notifyReminders: true,
    automation: { checkAfterEdit: true, draftRender: false, briefFile: true, reminders: true, reviewRound: true },
    backupKeep: 7,
    shortcuts: {},
    remindedOn: {},
    libraryDir: join(parse(defaultRoot).dir, 'Made Studio Library'),
    archiveDir: join(parse(defaultRoot).dir, 'Made Studio Archive'),
    defaultEditor: '',
    editorFor: {},
    consent: { claude: false, codex: false },
    houseSkills: null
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
