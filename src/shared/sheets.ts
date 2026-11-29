/**
 * Google Sheets, read only. Made Studio reads a sheet's CSV export through a link the user gives it:
 * either "File › Share › Publish to web" as CSV, or a sheet shared as "Anyone with the link can view".
 * No Google sign-in, tokens or write access are involved, so the sheet can never be changed from here.
 */

/** The CSV download address for a Google Sheets link, or null when it is not a Sheets link. */
export function sheetCsvUrl(link: string): string | null {
  let url: URL
  try { url = new URL(link.trim()) } catch { return null }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null
  const published = /^\/spreadsheets\/d\/e\/([\w-]{10,200})\/pub(?:html)?$/.exec(url.pathname)
  if (published) {
    const gid = url.searchParams.get('gid')
    return `https://docs.google.com/spreadsheets/d/e/${published[1]}/pub?output=csv${gid && /^\d+$/.test(gid) ? `&gid=${gid}` : ''}${url.searchParams.get('single') ? '&single=true' : ''}`
  }
  const shared = /^\/spreadsheets\/d\/([\w-]{20,200})(?:\/|$)/.exec(url.pathname)
  if (!shared) return null
  const gid = /gid=(\d+)/.exec(url.hash)?.[1] ?? url.searchParams.get('gid')
  return `https://docs.google.com/spreadsheets/d/${shared[1]}/export?format=csv${gid && /^\d+$/.test(gid) ? `&gid=${gid}` : ''}`
}

/** Hosts a Sheets CSV download may come from after redirects. */
export const sheetHostAllowed = (host: string) => host === 'docs.google.com' || /^[\w-]+\.googleusercontent\.com$/.test(host)
