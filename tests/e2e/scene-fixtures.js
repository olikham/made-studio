/** Small finished scenes for the Compose checks, filled into the same empty page an editor is given. */
const KINDS = {
  words: {
    vars: { headline: 'Make it', ending: 'move' },
    css: `.row{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:.25em;font:700 calc(var(--u)*15)/1 var(--look-heading);letter-spacing:-.04em;white-space:nowrap}.row b{color:var(--look-accent)}`,
    html: `<div class="row"><span data-word="headline"></span><b data-word="ending"></b></div>`,
    js: `tl.from('.row > *', { yPercent: 60, opacity: 0, filter: 'blur(14px)', duration: 0.7, stagger: 0.14, ease: 'power3.out' }, 0.05)`
  },
  number: {
    vars: { figure: '2.4M', caption: 'tasks done' },
    css: `#root{background:var(--look-surface)}.n{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2%}.n b{font:700 calc(var(--u)*24)/1 var(--look-heading);letter-spacing:-.04em;color:var(--look-accent)}.n span{font:400 calc(var(--u)*5)/1.2 var(--look-body);color:var(--look-text)}`,
    html: `<div class="n"><b data-word="figure"></b><span data-word="caption"></span></div>`,
    js: `tl.from('.n b', { scale: 0.5, opacity: 0, duration: 0.8, ease: 'back.out(1.6)' }, 0.05).from('.n span', { y: 40, opacity: 0, duration: 0.5, ease: 'power3.out' }, 0.45)`
  },
  prompt: {
    vars: { ask: 'Plan my week' },
    css: `.p{position:absolute;left:14%;right:14%;top:50%;height:calc(var(--u)*13);margin-top:calc(var(--u)*-6.5);border-radius:calc(var(--look-corners)*3);background:var(--look-surface);display:flex;align-items:center;padding:0 calc(var(--u)*5);box-shadow:0 calc(var(--u)*2) calc(var(--u)*7) color-mix(in srgb,var(--look-text) 22%,transparent);font:400 calc(var(--u)*5)/1 var(--look-body);color:var(--look-text)}.p i{margin-left:auto;width:calc(var(--u)*7);height:calc(var(--u)*7);border-radius:50%;background:var(--look-accent)}`,
    html: `<div class="p"><span data-word="ask"></span><i></i></div>`,
    js: `tl.from('.p', { scaleX: 0.4, opacity: 0, duration: 0.7, ease: 'power3.out' }, 0.05).from('.p span', { clipPath: 'inset(0 100% 0 0)', duration: 0.8, ease: 'none' }, 0.5).from('.p i', { scale: 0, duration: 0.5, ease: 'back.out(2)' }, 1.1)`
  }
}

const escape = (s) => JSON.stringify(s).slice(1, -1).replace(/'/g, '&#39;').replace(/&(?!#)/g, '&amp;')
/** The page with one of the scenes in it. `words` replaces its own. */
export function fill(page, kind, words = {}) {
  const k = KINDS[kind], vars = { ...k.vars, ...words }
  const declared = Object.entries(vars).map(([id, value]) => `,{"id":"${id}","type":"string","label":"${id[0].toUpperCase()}${id.slice(1)}","default":"${escape(value)}","maxLength":24}`).join('')
  const size = { w: Number(/data-width="(\d+)"/.exec(page)[1]), h: Number(/data-height="(\d+)"/.exec(page)[1]) }
  return page.replace(/\]'>/, () => `${declared}]'>`)
    .replace('/* your styles */', () => `#root{--u:${Math.min(size.w, size.h * 1.3) / 100}px}${k.css}`)
    .replace('<!-- your layers -->', () => k.html)
    .replace('// your animation', () => `for (const el of document.querySelectorAll('[data-word]')) { el.textContent = v[el.dataset.word]; fit(el, ${Math.round(size.w * 0.8)}) }\n  ${k.js}`)
}

/** A finished scene arranged for the size its page is now set to. */
export function refit(page) {
  const w = Number(/data-width="(\d+)"/.exec(page)[1]), h = Number(/data-height="(\d+)"/.exec(page)[1])
  return page.replace(/#root\{--u:[\d.]+px\}/, `/* fitted */#root{--u:${Math.min(w, h * 1.3) / 100 * (h > w ? 0.8 : 1)}px}`).replace(/fit\(el, \d+\)/, `fit(el, ${Math.round(w * 0.8)})`)
}
