/**
 * Puts approved animations from your own library into the app, so that everyone who installs it starts with them.
 *
 *   node scripts/include-animations.mjs                      lists what could be included
 *   node scripts/include-animations.mjs "Kinetic words" ...  includes these
 *
 * Only what was learnt and the samples are copied: never the videos it was learnt from, their names or your notes.
 * Nothing in your library is changed. Run it again after teaching one of them more.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, parse, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const library = join(process.env.MADE_STUDIO_DATA_DIR || join(parse(root).root, 'Made Studio Data'), 'library', 'parts', 'items')
const to = process.env.MADE_STUDIO_ANIMATIONS || join(root, 'resources', 'animations')
const parts = (existsSync(library) ? readdirSync(library) : []).flatMap((id) => {
  try { const part = JSON.parse(readFileSync(join(library, id, 'part.json'), 'utf8')); return part.approved?.samples?.length ? [part] : [] } catch { return [] }
})
const asked = process.argv.slice(2)
if (!asked.length) {
  console.log(parts.length ? `Approved, so these can be included:\n${parts.map((p) => `  ${p.name} (${p.category})`).join('\n')}` : 'No animation is approved yet.')
  process.exit()
}
for (const name of asked) {
  const part = parts.find((p) => p.name.toLowerCase() === name.toLowerCase())
  if (!part) { console.error(`“${name}” is not an approved animation.`); process.exitCode = 1; continue }
  // Too near to one of the references, it would be handing out somebody else's work.
  const kept = part.approved.samples.flatMap((s, i) => s.close ? [] : [{ ...s, from: join(library, part.id, 'versions', part.approved.id, 'samples', String(i + 1)) }])
  if (!kept.length) { console.error(`Every sample of “${part.name}” is too close to one of its references. Teach it again first.`); process.exitCode = 1; continue }
  const folder = join(to, part.id)
  rmSync(folder, { recursive: true, force: true })
  kept.forEach((s, i) => {
    const into = join(folder, 'samples', String(i + 1))
    mkdirSync(into, { recursive: true })
    for (const file of ['index.html', 'sample.mp4']) if (existsSync(join(s.from, file))) copyFileSync(join(s.from, file), join(into, file))
  })
  const approved = { ...part.approved, exampleIds: [], samples: kept.map(({ name, idea }) => ({ name, idea, close: null })) }
  writeFileSync(join(folder, 'part.json'), `${JSON.stringify({ id: part.id, name: part.name, category: part.category, createdAt: part.createdAt, approved }, null, 2)}\n`)
  console.log(`Included ${part.name}`)
}
