/** The look of the whole video. Every scene follows at once. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import { ImagePlus, X } from 'lucide-react'
import { LOOKS, type Look } from '@shared/compose'
import { FONTS } from '@shared/fonts'
import { api, attempt, cx } from '../lib'
import { Tip } from '../ui'
import type { Compose } from './use-compose'

const files = import.meta.glob<string>('../../../../resources/fonts/*.woff2', { query: '?url', import: 'default', eager: true })
let loaded = false
/** The videos' own fonts, so a choice of font is shown in that font. */
function loadFonts() {
  if (loaded) return
  loaded = true
  for (const f of FONTS) {
    const url = files[`../../../../resources/fonts/${f.file}-${f.weights.includes(700) ? 700 : 400}.woff2`]
    if (url) document.fonts.add(new FontFace(`Video ${f.name}`, `url("${url}")`, { weight: '100 900' }))
  }
}
const shown = (name: string) => `"Video ${name}", sans-serif`
const COLOURS = [['background', 'Background'], ['text', 'Text'], ['accent', 'Accent'], ['surface', 'Surface']] as const
const lift = 'transition-transform duration-150 ease-out-strong hover:scale-112'

/** A look as a small card: its ground, its type and its colours. */
function LookCard({ look }: { look: Look }) {
  return (
    <span aria-hidden className="relative flex aspect-video w-full items-center justify-center" style={{ background: look.background }}>
      <span data-own className="text-[26px] leading-none" style={{ color: look.text, fontFamily: shown(look.heading) }}>Aa</span>
      <span className="absolute right-2 bottom-2 flex gap-1"><i className="size-2.5 rounded-full" style={{ background: look.accent }} /><i className="size-2.5 rounded-full" style={{ background: look.surface }} /></span>
    </span>
  )
}

function Swatch({ label, value, onPick }: { label: string; value: string; onPick: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null), [now, setNow] = useState(value), pick = useRef(onPick)
  pick.current = onPick
  useEffect(() => setNow(value), [value])
  // The browser's own "change" comes once, when the picker closes; React's comes with every movement in it.
  useEffect(() => { const el = input.current!, done = () => pick.current(el.value); el.addEventListener('change', done); return () => el.removeEventListener('change', done) }, [])
  return (
    <Tip label={label} side="left">
      <label className={cx('relative block size-8 rounded-full shadow-[0_0_0_1.5px_oklch(1_0_0/22%)] focus-within:shadow-[0_0_0_2px_var(--accent)]', lift)} style={{ background: now }}>
        <input ref={input} type="color" aria-label={label} value={now} onChange={(e) => setNow(e.target.value)} className="absolute inset-0 size-full opacity-0" />
      </label>
    </Tip>
  )
}

function Pop({ label, trigger, children, width }: { label: string; trigger: ReactNode; children: ReactNode; width: string }) {
  return (
    <Popover.Root>
      <Tip label={label} side="left"><Popover.Trigger aria-label={label} className={cx('flex size-8 items-center justify-center rounded-full', lift)}>{trigger}</Popover.Trigger></Tip>
      <Popover.Portal><Popover.Positioner side="left" sideOffset={16} className="z-50">
        <Popover.Popup className={cx('pop rounded-2xl bg-panel p-3 shadow-(--shadow) outline-none', width)}><Popover.Title className="sr-only">{label}</Popover.Title>{children}</Popover.Popup>
      </Popover.Positioner></Popover.Portal>
    </Popover.Root>
  )
}

export function LookStrip({ c }: { c: Compose }) {
  const { look } = c.view, set = (patch: Partial<Look>) => void c.run({ do: 'look', look: { ...look, ...patch } })
  useEffect(loadFonts, [])
  const logo = async () => {
    if (look.logo) return void c.run({ do: 'logo', path: null })
    const path = (await attempt(() => api('dialog.files', { title: 'Choose a logo' })))?.[0]
    if (path) void c.run({ do: 'logo', path })
  }
  const fonts = (key: 'heading' | 'body') => (
    <div role="radiogroup" aria-label={key === 'heading' ? 'Heading font' : 'Text font'} className="grid max-h-80 gap-0.5 overflow-y-auto">
      {FONTS.map((f) => (
        <button key={f.name} type="button" role="radio" aria-checked={look[key] === f.name} onClick={() => set({ [key]: f.name })} style={{ fontFamily: shown(f.name) }}
          className={cx('rounded-lg px-3 py-1.5 text-left leading-tight transition-colors duration-100 hover:bg-hover', key === 'heading' ? 'text-[17px]' : 'text-[14px]', look[key] === f.name ? 'text-accent' : 'text-fg-2')}>{f.name}</button>
      ))}
    </div>
  )
  const line = <span aria-hidden className="h-px w-5 bg-line-strong" />
  return (
    <div role="toolbar" aria-label="Look" aria-orientation="vertical" data-testid="look" className="glass flex shrink-0 flex-col items-center gap-3 rounded-full px-2.5 py-4">
      <Pop label="Looks" width="w-[340px]" trigger={<span aria-hidden className="grid size-7 grid-cols-2 overflow-hidden rounded-full shadow-[0_0_0_1.5px_oklch(1_0_0/22%)]">{[look.background, look.accent, look.surface, look.text].map((x, i) => <i key={i} style={{ background: x }} />)}</span>}>
        <div className="grid grid-cols-2 gap-2.5">
          {LOOKS.map((l) => <button key={l.name} type="button" aria-label={l.name} onClick={() => set({ ...l.look, logo: look.logo })} className="lit-hover overflow-hidden rounded-xl border border-[var(--glass-edge)]"><LookCard look={l.look} /></button>)}
        </div>
      </Pop>
      {line}
      {COLOURS.map(([key, label]) => <Swatch key={key} label={label} value={look[key]} onPick={(v) => set({ [key]: v })} />)}
      {line}
      <Pop label="Fonts" width="w-[400px]" trigger={<span aria-hidden data-own className="text-[20px] leading-none" style={{ fontFamily: shown(look.heading) }}>Aa</span>}>
        <div className="grid grid-cols-2 gap-2">{fonts('heading')}{fonts('body')}</div>
      </Pop>
      <Tip label={look.logo ? 'Remove the logo' : 'Add a logo'} side="left">
        <button type="button" aria-label={look.logo ? 'Remove the logo' : 'Add a logo'} onClick={() => void logo()} className={cx('group/logo relative flex size-8 items-center justify-center overflow-hidden rounded-full text-fg-3 hover:text-fg', lift)}>
          {c.view.logo ? <>
            <img src={c.view.logo} alt="" className="size-full object-contain p-1" />
            <span className="absolute inset-0 flex items-center justify-center bg-[oklch(0_0_0/60%)] text-[oklch(1_0_0)] opacity-0 group-hover/logo:opacity-100"><X size={14} /></span>
          </> : <ImagePlus size={17} strokeWidth={1.6} />}
        </button>
      </Tip>
    </div>
  )
}
