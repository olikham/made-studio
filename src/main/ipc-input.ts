/**
 * Every IPC call is checked here before its handler runs (U17): the input must be an object, the fields a
 * handler needs must be there, and the fields Made Studio knows by name must have the right type. A bad
 * call then fails with a clear message instead of a TypeError deep inside a service. Handlers still
 * validate their own detail (the record schemas, settings, render settings and so on).
 */
import { z } from 'zod'
import type { Api, Channel } from '@shared/types'

// Loose by default: a field that is sent must have the right type, but may be empty or null. Only the
// fields a channel requires (below) must be present, and a required path must not be empty.
const ref = z.union([z.string().max(400), z.number().finite()]).nullable()
const text = (max: number) => z.string().max(max).nullable()
const list = z.array(z.unknown()).max(10_000)
const object = z.record(z.string(), z.unknown())
const time = z.number().finite().nullable()
const PATHS = new Set(['dir', 'path', 'file', 'src', 'url', 'dataUrl'])

/** Fields known by name, checked wherever they appear. */
const FIELDS: Record<string, z.ZodType> = {
  projectId: ref, id: ref, exampleId: ref, versionId: ref, pieceId: ref, elementId: ref, templateId: ref, editorId: ref, sha: text(100),
  dir: text(4000), path: text(4000), file: text(4000), src: text(4000), url: text(4000), dataUrl: text(200_000_000),
  paths: z.array(z.string().min(1).max(4000)).max(10_000), ids: z.array(z.union([z.string().max(400), z.number()])).max(10_000),
  assetIds: list, tags: list, leads: list,
  patch: object, data: object, values: object, storyboard: object, settings: object,
  time, start: time, duration: time,
  kind: text(100), note: text(2000), from: text(400), to: text(400), month: text(20), field: text(100), tag: text(200),
  days: z.number(), chosen: z.number(), on: z.boolean()
}

/** The fields a channel's contract does not mark optional: only these may be required here. */
type Needed<Input> = { [K in keyof Input]-?: {} extends Pick<Input, K> ? never : K }[keyof Input]
type Requirements = { [C in Channel]?: Needed<Api[C][0]>[] }

/** The fields each channel cannot do without. From the handlers' own parameters in ipc.ts, minus the optional ones. */
export const REQUIRED: Record<string, string[]> = {
  'agent.allow': ['projectId', 'rule'],
  'agent.history': ['projectId'],
  'agent.stop': ['projectId'],
  'ai.application': ['id', 'editorId'],
  'ai.outreach': ['id', 'editorId'],
  'ai.proposal': ['id', 'editorId'],
  'ai.readListing': ['id', 'editorId'],
  'ai.research': ['id', 'editorId'],
  'assembly.build': ['projectId'],
  'assets.copyTo': ['ids', 'projectId'],
  'assets.import': ['projectId', 'paths'],
  'assets.list': ['projectId'],
  'assets.peaks': ['projectId', 'src'],
  'assets.remove': ['id'],
  'assets.rescan': ['projectId'],
  'assets.tag': ['ids', 'tags'],
  'assets.update': ['id'],
  'beats.get': ['projectId'],
  'business.finance': ['month'],
  'business.reminders': ['days'],
  'capacity.landing': ['name', 'type', 'deadline'],
  'projects.version': ['id', 'aspect'],
  'hooks.state': ['projectId'],
  'hooks.make': ['projectId', 'ideas', 'agent', 'editorId'],
  'hooks.use': ['projectId', 'name'],
  'ai.leads': ['editorId'],
  'ai.hooks': ['projectId', 'editorId'],
  'checkpoints.create': ['projectId'],
  'checkpoints.list': ['projectId'],
  'checkpoints.restore': ['projectId', 'sha'],
  'collections.add': ['id', 'assetIds'],
  'collections.create': ['name'],
  'collections.remove': ['id'],
  'collections.removeItems': ['id', 'assetIds'],
  'components.files': ['projectId'],
  'components.insert': ['id', 'projectId'],
  'components.remove': ['id'],
  'components.save': ['projectId'],
  'editors.checkUsage': ['id'],
  'editors.remove': ['id'],
  'editors.signIn': ['id'],
  'editors.signInCancel': ['id'],
  'editors.signInExternal': ['id'],
  'editors.signOut': ['id'],
  'editors.update': ['id'],
  'footage.get': ['projectId'],
  'captions.burn': ['projectId', 'look'],
  'captions.export': ['projectId'],
  'transcripts.search': ['query'],
  'footage.log': ['projectId'],
  'frames.capture': ['projectId'],
  'frames.save': ['projectId', 'dataUrl'],
  'invoices.balance': ['projectId'],
  'invoices.draftBalance': ['projectId'],
  'invoices.pdf': ['id'],
  'library.drag': ['id'],
  'library.peaks': ['id'],
  'library.remove': ['ids'],
  'library.tag': ['ids', 'tag', 'on'],
  'library.update': ['id'],
  'library.use': ['ids', 'projectId'],
  'markers.add': ['projectId'],
  'markers.list': ['projectId'],
  'markers.remove': ['id'],
  'outreach.addLeads': ['leads'],
  'outreach.importSheet': ['url'],
  'outreach.won': ['id'],
  'params.apply': ['projectId', 'values'],
  'params.list': ['projectId'],
  'portfolio.attach': ['id', 'field'],
  'portfolio.fromProject': ['projectId'],
  'presets.remove': ['id'],
  'presets.save': ['text'],
  'preview.start': ['projectId'],
  'projects.duplicate': ['id'],
  'projects.get': ['id'],
  'projects.import': ['dir'],
  'projects.poster': ['id'],
  'projects.remove': ['id'],
  'projects.update': ['id', 'patch'],
  'proposals.accept': ['id', 'chosen'],
  'proposals.pdf': ['id'],
  'qa.addIssue': ['projectId', 'text'],
  'qa.clientNotes': ['projectId', 'text'],
  'qa.get': ['projectId'],
  'qa.issue': ['projectId', 'id'],
  'qa.manual': ['projectId', 'item', 'status'],
  'qa.signOff': ['projectId'],
  'records.list': ['kind'],
  'records.remove': ['kind', 'id'],
  'records.restore': ['kind', 'id'],
  'portfolio.caseStudyPdf': ['id'],
  'ai.caseStudy': ['id', 'editorId'],
  'storage.tidyPlan': ['days'],
  'storage.tidy': ['days', 'keys'],
  'storage.archive': ['id'],
  'storage.restore': ['path'],
  'records.purge': ['kind', 'id'],
  'records.save': ['kind', 'id', 'data'],
  'references.add': ['projectId'],
  'references.list': ['projectId'],
  'references.remove': ['projectId', 'name'],
  'registry.add': ['projectId', 'name'],
  'render.cancel': ['id'],
  'covers.candidates': ['id'],
  'covers.choose': ['id', 'time'],
  'review.make': ['id'],
  'render.deliver': ['id'],
  'render.enqueue': ['projectId', 'settings'],
  'render.log': ['id'],
  'render.retry': ['id'],
  'shell.openPath': ['path'],
  'shell.reveal': ['path'],
  'storyboard.get': ['projectId'],
  'storyboard.save': ['projectId', 'storyboard'],
  'studio.progress': ['projectId'],
  'styles.addExamples': ['id'],
  'styles.removeExample': ['id', 'exampleId'],
  'styles.edit': ['id', 'patch'],
  'styles.train': ['id', 'editorId'],
  'styles.stop': ['id'],
  'styles.answer': ['id', 'values', 'editorId'],
  'styles.decide': ['id', 'on'],
  'styles.versions': ['id'],
  'styles.restore': ['id', 'versionId'],
  'styles.reveal': ['id'],
  'compose.get': ['projectId'],
  'compose.do': ['projectId', 'op'],
  'compose.spots': ['projectId'],
  'parts.create': ['name', 'category'],
  'parts.update': ['id', 'patch'],
  'parts.remove': ['id'],
  'parts.retry': ['id', 'editorId'],
  'parts.learn': ['id', 'on'],
  'parts.approve': ['id'],
  'parts.note': ['id', 'note', 'editorId'],
  'parts.categories': ['from', 'to'],
  'parts.upload': ['editorId'],
  'parts.carryOn': ['from', 'editorId'],
  'parts.uploadRetry': ['id', 'editorId'],
  'parts.uploadRemove': ['id'],
  'parts.piece': ['id', 'pieceId', 'patch'],
  'parts.pieceJoin': ['id', 'pieceId'],
  'parts.pieceAdd': ['id', 'start', 'duration'],
  'parts.accept': ['id', 'ids'],
  'parts.exampleMove': ['id', 'exampleId', 'to'],
  'parts.exampleRemove': ['id', 'exampleId'],
  'templates.refreshParams': ['id'],
  'templates.remove': ['id'],
  'templates.save': ['projectId'],
  'templates.update': ['id'],
  'timeline.edit': ['projectId', 'file', 'elementId'],
  'timeline.get': ['projectId'],
  'validate.run': ['projectId'],
} satisfies Requirements

const schemas = new Map<string, z.ZodType>()
function schemaFor(channel: string): z.ZodType {
  let schema = schemas.get(channel)
  if (!schema) {
    const shape: Record<string, z.ZodType> = {}
    for (const [name, type] of Object.entries(FIELDS)) shape[name] = type.optional()
    schema = z.looseObject(shape)
    schemas.set(channel, schema)
  }
  return schema
}

/** Check one call's input. Returns it unchanged (handlers keep their own parsing); throws a ZodError if it is unusable. */
export function checkInput(channel: string, input: unknown): unknown {
  // Calls that take nothing may send nothing.
  if ((input === undefined || input === null) && !REQUIRED[channel]) return input
  const value = input ?? {}
  schemaFor(channel).parse(value)
  // Presence is checked by hand: a schema skips keys that are absent.
  const fields = value as Record<string, unknown>
  const issues = (REQUIRED[channel] ?? []).flatMap((name) => {
    const message = fields[name] === undefined ? `${name} is missing.`
      : PATHS.has(name) && (typeof fields[name] !== 'string' || fields[name] === '') ? `${name} is empty.` : null
    return message ? [{ code: 'custom' as const, path: [name], message, input: fields[name] }] : []
  })
  if (issues.length) throw new z.ZodError(issues)
  return input
}
