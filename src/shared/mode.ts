/** What the Business tools switch decides, in one place. Pure. */
import type { RecordKind } from './business'
import { STATUS_LABELS, type ProjectStatus, type Settings } from './types'

/** Pages that only exist with business on. */
export const BUSINESS_PAGES: readonly string[] = ['clients', 'opportunities', 'outreach', 'portfolio', 'finances']

/** The page to show when one is asked for: Home stands in for a business page while business is off. */
export const pageFor = <P extends string>(page: P, business: boolean): P | 'home' => (!business && BUSINESS_PAGES.includes(page) ? 'home' : page)

/** Saved with the business records, but every editor has them. */
export const isBusinessKind = (kind: RecordKind): boolean => kind !== 'styles'

const PLAIN_STATUS: Partial<Record<ProjectStatus, string>> = { brief: 'Brief', 'client-review': 'Out for review' }
export const statusLabel = (status: ProjectStatus, business: boolean): string => (business ? null : PLAIN_STATUS[status]) ?? STATUS_LABELS[status]

/** What a pasted review note is marked as in QA.md. */
export const noteSource = (business: boolean) => (business ? 'Client' : 'Feedback')
/** A review note as shown: ones saved as the client's read as feedback while business is off. */
export const issueText = (text: string, business: boolean) => (business ? text : text.replace(/^Client: /, 'Feedback: '))

/** A ready-made instruction to an editor, as the user reads it: a video without a client is judged by its viewer. */
export const plainPrompt = (text: string, business: boolean) => (business ? text
  : text.replace('a demanding client', 'a demanding viewer').replace('before the client sees this', 'before anyone sees this').replace('a client would notice', 'a viewer would notice'))

/** The name question is asked once, and never when a name is known. */
export const askName = (s: Pick<Settings, 'nameAsked' | 'businessName'>): boolean => !s.nameAsked && !s.businessName.trim()
