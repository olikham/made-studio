/**
 * The offline client review page (V5): one self-contained HTML file beside a copy of the video. The client
 * plays it, adds notes at moments, and copies or downloads them as text in the form Made Studio's "paste
 * client notes" reads (src/shared/client-notes.ts). No network: the page's Content-Security-Policy allows
 * only its own inline script (by hash), its own styles and the video file beside it. Nothing is uploaded.
 */
import { createHash } from 'node:crypto'
import { copyFile } from 'node:fs/promises'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomic } from './paths'

/** "0:04.5", "1:02.0", "1:02:03.0": a moment as the client-notes parser reads it. Also runs inside the page. */
export function noteClock(seconds: number): string {
  const tenths = Math.max(0, Math.round(seconds * 10))
  const s = Math.floor(tenths / 10) % 60
  const m = Math.floor(tenths / 600) % 60
  const h = Math.floor(tenths / 36000)
  const tail = `${String(s).padStart(2, '0')}.${tenths % 10}`
  return h ? `${h}:${String(m).padStart(2, '0')}:${tail}` : `${m}:${tail}`
}

/** The notes as plain text, one per line, earliest first, general notes last. Also runs inside the page. */
export function notesText(notes: { time: number | null; text: string }[]): string {
  const clean = notes.map((n) => ({ time: n.time, text: n.text.replace(/\s+/g, ' ').trim() })).filter((n) => n.text)
  const timed = clean.filter((n) => n.time !== null).sort((a, b) => (a.time as number) - (b.time as number))
  const general = clean.filter((n) => n.time === null)
  return [...timed.map((n) => `${noteClock(n.time as number)} ${n.text}`), ...general.map((n) => n.text)].join('\n')
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const STYLE = `
:root{color-scheme:dark;--bg:#111113;--panel:#1b1b1f;--line:#2c2c33;--fg:#ececf1;--fg2:#a8a8b3;--accent:#8ab4ff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
main{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:20px;max-width:1280px;margin:0 auto;padding:20px}
@media (max-width:860px){main{grid-template-columns:1fr}}
header{grid-column:1/-1}h1{margin:0;font-size:20px;font-weight:600}header p{margin:4px 0 0;color:var(--fg2)}
video{width:100%;max-height:78vh;background:#000;border-radius:8px}
aside{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:10px;min-height:0}
textarea{width:100%;min-height:64px;resize:vertical;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:8px;font:inherit}
textarea:focus,button:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button{font:inherit;border:1px solid var(--line);background:#26262c;color:var(--fg);border-radius:6px;padding:6px 10px;cursor:pointer}
button.primary{background:var(--accent);border-color:var(--accent);color:#0c1426;font-weight:600}
.row{display:flex;gap:6px;flex-wrap:wrap}ol{list-style:none;margin:0;padding:0;overflow:auto;display:flex;flex-direction:column;gap:6px}
li{display:flex;gap:8px;align-items:flex-start;border:1px solid var(--line);border-radius:6px;padding:6px}
li textarea{min-height:36px;border:0;padding:2px;background:transparent}
.time{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:var(--accent);background:none;border:0;padding:2px 4px;white-space:nowrap}
.muted{color:var(--fg2);font-size:12px}.del{border:0;background:none;color:var(--fg2);padding:2px 6px}kbd{border:1px solid var(--line);border-radius:4px;padding:0 4px;font-size:11px}`

function script(storageKey: string): string {
  return `
${noteClock.toString()}
${notesText.toString()}
const KEY = ${JSON.stringify(storageKey)};
const video = document.getElementById('video');
const list = document.getElementById('notes');
const draft = document.getElementById('draft');
const status = document.getElementById('status');
let notes = [];
try { notes = JSON.parse(localStorage.getItem(KEY) || '[]').filter((n) => n && typeof n.text === 'string'); } catch (e) { notes = []; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(notes)); } catch (e) {} };
function say(text) { status.textContent = text; }
function render() {
  list.replaceChildren();
  const order = notes.map((n, i) => [n, i]).sort((a, b) => (a[0].time === null) - (b[0].time === null) || (a[0].time ?? 0) - (b[0].time ?? 0));
  for (const [note, index] of order) {
    const li = document.createElement('li');
    const time = document.createElement('button');
    time.className = 'time'; time.type = 'button';
    time.textContent = note.time === null ? 'General' : noteClock(note.time);
    if (note.time !== null) time.addEventListener('click', () => { video.currentTime = note.time; video.pause(); });
    const text = document.createElement('textarea');
    text.value = note.text; text.setAttribute('aria-label', 'Note');
    text.addEventListener('input', () => { notes[index].text = text.value; save(); });
    const del = document.createElement('button');
    del.className = 'del'; del.type = 'button'; del.textContent = '✕'; del.setAttribute('aria-label', 'Delete note');
    del.addEventListener('click', () => { notes.splice(index, 1); save(); render(); });
    li.append(time, text, del);
    list.append(li);
  }
  document.getElementById('count').textContent = notes.length ? notes.length + (notes.length === 1 ? ' note' : ' notes') : 'No notes yet';
}
function add(general) {
  const text = draft.value.trim();
  if (!text) { draft.focus(); say('Type the note first.'); return; }
  notes.push({ time: general ? null : Math.round(video.currentTime * 10) / 10, text });
  draft.value = ''; save(); render(); say('Note added.');
}
function stamp() { document.getElementById('at').textContent = noteClock(video.currentTime); }
video.addEventListener('timeupdate', stamp); video.addEventListener('seeked', stamp);
document.getElementById('add').addEventListener('click', () => add(false));
document.getElementById('general').addEventListener('click', () => add(true));
draft.addEventListener('focus', () => video.pause());
draft.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(false); } });
document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLTextAreaElement) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); video.pause(); draft.focus(); }
});
document.getElementById('copy').addEventListener('click', async () => {
  const text = notesText(notes);
  if (!text) { say('There are no notes to copy.'); return; }
  try { await navigator.clipboard.writeText(text); }
  catch (e) { const area = document.createElement('textarea'); area.value = text; document.body.append(area); area.select(); document.execCommand('copy'); area.remove(); }
  say('Notes copied. Paste them into your reply.');
});
document.getElementById('download').addEventListener('click', () => {
  const text = notesText(notes);
  if (!text) { say('There are no notes to save.'); return; }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text + '\\n'], { type: 'text/plain' }));
  link.download = 'notes.txt'; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  say('Saved notes.txt.');
});
render(); stamp();`
}

/** The page itself. `video` is the file name beside it. */
export function reviewPageHtml(o: { title: string; client: string; by: string; version: number; video: string; storageKey: string }): string {
  const code = script(o.storageKey)
  const hash = createHash('sha256').update(code, 'utf8').digest('base64')
  const csp = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; media-src 'self' file: blob:; img-src data:; base-uri 'none'; form-action 'none'`
  const title = escapeHtml(o.title)
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Review: ${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header><h1>${title}</h1><p>${o.client ? `${escapeHtml(o.client)} · ` : ''}Version ${o.version} for review${o.by.trim() ? ` · ${escapeHtml(o.by.trim())}` : ''}</p></header>
<section aria-label="Video"><video id="video" src="${escapeHtml(encodeURI(o.video))}" controls preload="metadata" playsinline></video>
<p class="muted">Pause where something should change, write the note and press <strong>Add note</strong>. <kbd>N</kbd> pauses and starts a note. Notes stay in this browser until you send them.</p></section>
<aside aria-label="Notes">
<label for="draft"><strong>Note at <span id="at">0:00.0</span></strong></label>
<textarea id="draft" placeholder="What should change here?"></textarea>
<div class="row"><button id="add" class="primary" type="button">Add note</button><button id="general" type="button">Add as general note</button></div>
<div class="row" style="justify-content:space-between;align-items:center"><span id="count" class="muted"></span><span id="status" class="muted" role="status"></span></div>
<ol id="notes"></ol>
<div class="row"><button id="copy" class="primary" type="button">Copy notes</button><button id="download" type="button">Download notes.txt</button></div>
<p class="muted">Send the copied notes (or notes.txt) back by email or message. Nothing on this page is uploaded.</p>
</aside>
</main>
<script>${code}</script>
</body>
</html>
`
}

/** Writes the review folder: a copy of the video, review.html and a short README. Returns the page path. */
export async function writeReviewPage(folder: string, video: string, o: { title: string; client: string; by: string; version: number; key: string }): Promise<string> {
  mkdirSync(folder, { recursive: true })
  const name = video.split(/[\\/]/).pop()!
  if (!existsSync(join(folder, name))) await copyFile(video, join(folder, name))
  const page = join(folder, 'review.html')
  writeFileAtomic(page, reviewPageHtml({ title: o.title, client: o.client, by: o.by, version: o.version, video: name, storageKey: `made-studio-review:${o.key}` }))
  writeFileAtomic(join(folder, 'README.txt'), [
    `${o.title}, version ${o.version} for review`, '',
    'Open review.html in a web browser (double-click it). Keep it in the same folder as the video.',
    'Pause where something should change, write the note, then press Add note.',
    'When you are done, press Copy notes and paste them into your reply, or send notes.txt.', ''
  ].join('\r\n'))
  return page
}
