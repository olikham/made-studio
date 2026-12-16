/**
 * Client revision notes, as clients actually send them ("0:04 logo bigger", "at 12s cut the um",
 * "0:04-0:07 too fast", "Love it overall!"), turned into QA issues with times. Pure.
 */

export interface ClientNote { time: number | null; end: number | null; text: string }

/** "1:02:03", "0:04", "00:04.5", "4s", "4.5 s", "4 sec", "4 seconds" → seconds. */
export function noteSeconds(raw: string): number | null {
  const s = raw.trim().toLowerCase()
  const clock = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(s)
  if (clock) return (Number(clock[1] ?? 0) * 3600) + Number(clock[2]) * 60 + Number(clock[3])
  const secs = /^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)$/.exec(s)
  return secs ? Number(secs[1]) : null
}

const STAMP = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:s|secs?|seconds?)\b`
// A time at the start ("0:04 …", "[0:04] …", "@0:04 …", "at 4s, …", "0:04-0:07 …").
const LEADING = new RegExp(String.raw`^[\[(@]?\s*(?:at\s+|around\s+)?(${STAMP})(?:\s*(?:-|–|—|to)\s*(${STAMP}))?[\])]?\s*[:,.\-–—]?\s*`, 'i')
// A time inside the line ("logo bigger at 0:04", "the um around 12s").
const INSIDE = new RegExp(String.raw`\b(?:at|around|@)\s*(${STAMP})(?:\s*(?:-|–|—|to)\s*(${STAMP}))?`, 'i')

/** One issue per line; lines with no time are kept as general notes. Bullets and numbering are dropped. */
export function parseClientNotes(text: string): ClientNote[] {
  return text.replace(/\r\n?/g, '\n').split('\n').flatMap((raw) => {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()
    if (!line) return []
    const lead = LEADING.exec(line)
    if (lead) {
      const rest = line.slice(lead[0].length).trim()
      if (rest) return [{ time: noteSeconds(lead[1]), end: lead[2] ? noteSeconds(lead[2]) : null, text: rest }]
    }
    const inside = INSIDE.exec(line)
    if (inside) {
      const rest = `${line.slice(0, inside.index)}${line.slice(inside.index + inside[0].length)}`.replace(/\s{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trim()
      return [{ time: noteSeconds(inside[1]), end: inside[2] ? noteSeconds(inside[2]) : null, text: rest || line }]
    }
    return [{ time: null, end: null, text: line }]
  }).map((n) => ({ ...n, text: n.text.slice(0, 560) }))
}

/** Where a project stands on revision rounds: "Round 2 of 2", and whether this one is beyond the deal. */
export function roundStatus(rounds: number, included: number | null, business = true): { label: string; over: boolean } {
  if (included === null) return { label: business ? `Client round ${rounds}` : `Round ${rounds}`, over: false }
  return { label: rounds > included ? `Round ${rounds} of ${included}: extra round, consider quoting` : `Round ${rounds} of ${included}`, over: rounds > included }
}
