/** Made Studio components: Base UI behaviour, our tokens. */
import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { Menu as BaseMenu } from '@base-ui/react/menu'
import { ContextMenu as BaseContext } from '@base-ui/react/context-menu'
import { Select as BaseSelect } from '@base-ui/react/select'
import { Switch as BaseSwitch } from '@base-ui/react/switch'
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip'
import { ArrowLeft, Briefcase, Check, ChevronDown, FolderKanban, Images, LoaderCircle, Palette, PoundSterling, Radar, Send, Settings, Shapes, Users, X, type LucideIcon, LayoutTemplate } from 'lucide-react'
import { createContext, useContext, useEffect, useState, type ComponentProps, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import { statusLabel } from '@shared/mode'
import { STATUS_LABELS, type ProjectStatus } from '@shared/types'
import { cx, useBusiness } from './lib'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:brightness-110 font-medium shadow-[inset_0_1px_0_oklch(1_0_0/22%),0_4px_16px_-6px_var(--accent)] hover:shadow-[inset_0_1px_0_oklch(1_0_0/22%),0_6px_24px_-4px_var(--accent)]',
  secondary: 'bg-raised/55 text-fg border border-[var(--glass-edge)] backdrop-blur-md hover:bg-raised/90 hover:border-line-strong shadow-[inset_0_1px_0_var(--glass-top)]',
  ghost: 'text-fg-2 hover:bg-hover hover:text-fg',
  danger: 'text-bad border border-[var(--glass-edge)] bg-raised/55 backdrop-blur-md hover:bg-raised/90 hover:border-line-strong'
}

export function Button({ variant = 'secondary', size = 'md', icon: Icon, busy, className, children, ...props }:
  ComponentProps<'button'> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; icon?: LucideIcon; busy?: boolean }) {
  return (
    <button
      type="button" {...props} disabled={props.disabled || busy}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] transition-[background-color,border-color,filter,transform,box-shadow] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45',
        size === 'sm' ? 'h-6 px-2 text-xs' : size === 'lg' ? 'h-8 px-3.5' : 'h-7 px-2.5', variants[variant], className)}
    >
      {busy ? <LoaderCircle size={14} className="spin" /> : Icon && <Icon size={14} strokeWidth={1.75} />}
      {children}
    </button>
  )
}

export function Tip({ label, keys, side = 'bottom', children }: { label: string; keys?: string; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactElement }) {
  return (
    // Esc still reaches what the tooltip sits on: a list that gave focus back to a button closes on the first press.
    <BaseTooltip.Root onOpenChange={(_, change) => { if (change.reason === 'escape-key') change.allowPropagation() }}>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side={side} sideOffset={6} className="z-60">
          <BaseTooltip.Popup className="pop flex max-w-80 items-center gap-2 rounded-md bg-raised px-2 py-1 text-xs text-fg shadow-(--shadow)">
            {label}{keys && <Kbd>{keys}</Kbd>}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  )
}

export function IconButton({ label, keys, icon: Icon, active, side, className, ...props }:
  ComponentProps<'button'> & { label: string; keys?: string; icon: LucideIcon; active?: boolean; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <Tip label={label} keys={keys} side={side}>
      <button
        type="button" aria-label={label} aria-pressed={active} {...props}
        className={cx('inline-flex size-6.5 shrink-0 items-center justify-center rounded-[8px] transition-[background-color,transform] duration-100 active:scale-[0.94] disabled:pointer-events-none disabled:opacity-35',
          active ? 'bg-hover text-fg' : 'text-fg-3 hover:bg-hover hover:text-fg', className)}
      >
        <Icon size={15} strokeWidth={1.75} />
      </button>
    </Tip>
  )
}

export const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded-sm border border-line bg-field px-1 font-sans text-2xs leading-4 text-fg-3">{children}</kbd>
)

const field = 'rounded-[9px] border border-[var(--glass-edge)] bg-field px-2.5 text-fg shadow-[inset_0_1px_0_var(--glass-top)] backdrop-blur-md placeholder:text-fg-3 transition-[border-color,box-shadow,background-color] duration-100 hover:border-line-strong focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-ring)] focus:outline-none disabled:opacity-45'
/** Fields fill their container unless the caller gives a width. */
const fill = (className?: string) => !/(^|\s)w-/.test(className ?? '') && 'w-full'
export const Input = ({ className, ...props }: ComponentProps<'input'>) => <input {...props} className={cx(field, 'h-7', fill(className), className)} />
export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => <textarea {...props} className={cx(field, 'resize-y py-1.5 leading-[19px]', fill(className), className)} />

/** Inside it, what a setting does shows when its name is pointed at, instead of as a line of text. */
export const Quiet = createContext(false)
const Named = ({ hint, children }: { hint?: string | false; children: ReactNode }) => hint ? <Tip label={hint} side="top"><span>{children}</span></Tip> : children

export function Field({ label, hint, children, className, aside }: { label: string; hint?: string; children: ReactNode; className?: string; aside?: ReactNode }) {
  const quiet = useContext(Quiet)
  return (
    <div className={cx('flex min-w-0 flex-col gap-1', className)}>
      {/* The hint sits outside the label so the control's accessible name is just the label. */}
      <label className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center justify-between gap-2 text-xs font-medium text-fg-2"><Named hint={quiet && hint}>{label}</Named>{aside}</span>
        {children}
      </label>
      {hint && <span className={quiet ? 'sr-only' : 'text-2xs text-fg-3'}>{hint}</span>}
    </div>
  )
}

const popup = 'pop min-w-40 rounded-md bg-raised p-1 shadow-(--shadow) outline-none'
const item = 'flex h-7 w-full cursor-default items-center gap-2 rounded-sm px-2 outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-40'

export function Select<T extends string>({ value, onChange, options, label, className, disabled }: {
  value: T; onChange: (value: T) => void; options: { value: T; label: string; disabled?: boolean }[]; label: string; className?: string; disabled?: boolean
}) {
  return (
    <BaseSelect.Root value={value} onValueChange={(v) => onChange(v as T)} disabled={disabled}>
      <BaseSelect.Trigger aria-label={label} className={cx(field, 'flex h-7 items-center justify-between gap-1.5 text-left', fill(className), className)}>
        <span className="truncate">{options.find((o) => o.value === value)?.label ?? (value || 'Default')}</span>
        <ChevronDown size={13} className="shrink-0 text-fg-3" />
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={4} alignItemWithTrigger={false} className="z-60">
          <BaseSelect.Popup className={cx(popup, 'max-h-72 min-w-(--anchor-width) overflow-auto')}>
            {options.map((o) => (
              <BaseSelect.Item key={o.value} value={o.value} disabled={o.disabled} className={cx(item, 'justify-between')}>
                <BaseSelect.ItemText>{o.label}</BaseSelect.ItemText>
                <BaseSelect.ItemIndicator><Check size={13} className="text-accent" /></BaseSelect.ItemIndicator>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  )
}

export type MenuEntry = 'separator' | { label: string; icon?: LucideIcon; onSelect: () => void; danger?: boolean; disabled?: boolean; keys?: string }

const entries = (list: MenuEntry[], Item: typeof BaseMenu.Item) => {
  // When some entries have icons (a tick on the chosen one, say), the rest keep the same text edge.
  const indent = list.some((e) => e !== 'separator' && e.icon)
  return list.map((e, i) => e === 'separator' ? <div key={i} className="mx-1 my-1 h-px bg-line" /> : (
    <Item key={i} onClick={e.onSelect} disabled={e.disabled} className={cx(item, e.danger && 'text-bad')}>
      {e.icon ? <e.icon size={14} strokeWidth={1.75} className={e.danger ? '' : 'text-fg-3'} /> : indent && <span aria-hidden className="w-3.5 shrink-0" />}
      <span className="flex-1 truncate">{e.label}</span>
      {e.keys && <Kbd>{e.keys}</Kbd>}
    </Item>
  ))
}

export function Menu({ trigger, items, align = 'end' }: { trigger: ReactElement; items: MenuEntry[]; align?: 'start' | 'end' }) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner sideOffset={4} align={align} className="z-60">
          <BaseMenu.Popup className={cx(popup, 'max-h-80 max-w-80 overflow-auto')}>{entries(items, BaseMenu.Item)}</BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  )
}

export function ContextMenu({ items, children, className, style }: { items: MenuEntry[]; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <BaseContext.Root>
      <BaseContext.Trigger className={className} style={style}>{children}</BaseContext.Trigger>
      <BaseContext.Portal>
        <BaseContext.Positioner className="z-60">
          <BaseContext.Popup className={popup}>{entries(items, BaseContext.Item as typeof BaseMenu.Item)}</BaseContext.Popup>
        </BaseContext.Positioner>
      </BaseContext.Portal>
    </BaseContext.Root>
  )
}

export function Dialog({ open, onClose, title, description, children, footer, width = 480 }: {
  open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; footer?: ReactNode; width?: number
}) {
  return (
    <BaseDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="scrim fixed inset-0 z-40 bg-[oklch(0_0_0/55%)]" />
        <BaseDialog.Popup
          style={{ width: `min(${width}px, calc(100vw - 48px))` }}
          className="modal fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-80px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg bg-panel shadow-(--shadow) outline-none">
          <header className="flex items-start gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0 flex-1">
              <BaseDialog.Title className="text-base font-semibold tracking-[-0.01em]">{title}</BaseDialog.Title>
              {description && <BaseDialog.Description className="mt-0.5 text-xs text-fg-3">{description}</BaseDialog.Description>}
            </div>
            <BaseDialog.Close aria-label="Close" className="inline-flex size-6 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"><X size={15} /></BaseDialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-auto p-4">{children}</div>
          {footer && <footer className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">{footer}</footer>}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  )
}

export function Switch({ checked, onChange, label, hint, clamp }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; clamp?: boolean }) {
  const quiet = useContext(Quiet)
  return (
    <label className="flex items-start justify-between gap-4">
      <span><span className="block text-fg"><Named hint={quiet && hint}>{label}</Named></span>{hint && <span title={clamp ? hint : undefined} className={quiet ? 'sr-only' : cx('text-2xs text-fg-3', clamp ? 'line-clamp-2' : 'block')}>{hint}</span>}</span>
      <BaseSwitch.Root checked={checked} onCheckedChange={onChange} className="mt-0.5 flex h-4 w-7 shrink-0 rounded-full border border-line-strong bg-chrome p-px transition-colors duration-150 data-[checked]:border-accent data-[checked]:bg-accent">
        <BaseSwitch.Thumb className="size-3 rounded-full bg-fg-3 transition-transform duration-150 ease-out-strong data-[checked]:translate-x-3 data-[checked]:bg-on-accent" />
      </BaseSwitch.Root>
    </label>
  )
}

export function Segmented<T extends string>({ value, onChange, options, label, plain, iconsOnly }: { value: T; onChange: (v: T) => void; label: string; options: { value: T; label: string; icon?: LucideIcon }[]; plain?: boolean; iconsOnly?: boolean }) {
  // Plain tabs are just words: the chosen one reads brighter, nothing else changes. Where space is short
  // (iconsOnly) they become icons, each named by its tooltip.
  if (plain) return (
    <div role="radiogroup" aria-label={label} className={cx('flex shrink-0 items-center', iconsOnly ? 'gap-1' : 'gap-3.5')}>
      {options.map((o) => {
        const tab = (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} aria-label={o.label}
            className={cx('h-6 text-xs font-medium whitespace-nowrap transition-colors duration-150', iconsOnly && o.icon && 'inline-flex w-7 items-center justify-center rounded-sm hover:bg-hover', value === o.value ? 'text-fg' : 'text-fg-3 hover:text-fg-2')}>
            {iconsOnly && o.icon ? <o.icon size={15} strokeWidth={1.75} /> : o.label}
          </button>
        )
        return iconsOnly && o.icon ? <Tip key={o.value} label={o.label}>{tab}</Tip> : tab
      })}
    </div>
  )
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 rounded-[10px] border border-[var(--glass-edge)] bg-field p-[3px] shadow-[inset_0_1px_2px_oklch(0_0_0/25%)] backdrop-blur-md">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} aria-label={o.label}
          className={cx('flex h-5.5 items-center gap-1.5 rounded-[7px] px-2.5 text-xs whitespace-nowrap transition-[color,background-color,box-shadow] duration-150', value === o.value ? 'bg-raised text-fg font-medium shadow-[0_1px_3px_oklch(0_0_0/35%),inset_0_1px_0_var(--glass-top)]' : 'text-fg-3 hover:text-fg')}>
          {o.icon ? <o.icon size={13} /> : o.label}
        </button>
      ))}
    </div>
  )
}

const STATUS_TONE: Record<ProjectStatus, string> = {
  brief: 'bg-info', planning: 'bg-info', generating: 'bg-accent', editing: 'bg-accent', 'internal-review': 'bg-warn',
  'client-review': 'bg-warn', revisions: 'bg-bad', approved: 'bg-ok', delivered: 'bg-ok', archived: 'bg-fg-4'
}
export const StatusDot = ({ status }: { status: ProjectStatus }) => <span aria-hidden className={cx('size-1.5 shrink-0 rounded-full', STATUS_TONE[status])} />
export const Status = ({ status }: { status: ProjectStatus }) => {
  const business = useBusiness()
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-2"><StatusDot status={status} />{statusLabel(status, business)}</span>
}
export const statusOptions = (business: boolean) => (Object.keys(STATUS_LABELS) as ProjectStatus[]).map((value) => ({ value, label: statusLabel(value, business) }))

/** A cover for something with no picture yet: a soft light in a colour of its own, picked from its name. */
export function Cover({ name, className, children }: { name: string; className?: string; children?: ReactNode }) {
  let h = 7
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  // Hues that sit well on the sky: teal, sea, blue, violet, rose and amber.
  const hues = [195, 170, 235, 285, 335, 55], hue = hues[h % hues.length], x = 15 + ((h >>> 9) % 55), y = 10 + ((h >>> 5) % 45)
  return (
    <span className={cx('relative flex items-center justify-center overflow-hidden text-white/70', className)}
      style={{ background: `radial-gradient(110% 95% at ${x}% ${y}%, oklch(0.6 0.12 ${hue} / 70%), transparent 62%), radial-gradient(90% 80% at ${100 - x}% 105%, oklch(0.5 0.12 ${(hue + 40) % 360} / 50%), transparent 66%), oklch(0.16 0.015 ${hue})` }}>
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(160deg,oklch(1_0_0/10%),transparent_40%)]" />
      {children}
    </span>
  )
}

export function Empty({ icon: Icon, title, children, action, big }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode; big?: boolean }) {
  if (big) return (
    // A whole page with nothing in it yet: a lit emblem in orbit, a serif title, and the next step.
    <div className="relative isolate flex h-full min-h-[420px] flex-col items-center justify-center p-8 text-center">
      <div aria-hidden className="absolute top-1/2 left-1/2 -z-10 size-[560px] -translate-x-1/2 -translate-y-[60%] rounded-full" style={{ background: 'radial-gradient(circle, color-mix(in oklab, var(--accent) 12%, transparent), transparent 62%)' }} />
      <div aria-hidden className="rise relative mb-7 flex size-44 items-center justify-center">
        <span className="absolute inset-0 rounded-full border border-accent/15" />
        <span className="absolute inset-5 rounded-full border border-accent/25" />
        <span className="orbit absolute inset-0 rounded-full"><span className="absolute top-1/2 -left-[3px] size-1.5 rounded-full bg-accent shadow-[0_0_12px_2px_var(--accent)]" /></span>
        <span className="orbit-slow absolute inset-5 rounded-full"><span className="absolute -top-[2px] left-1/2 size-1 rounded-full bg-fg shadow-[0_0_8px_1px_var(--accent)]" /></span>
        <span className="relative flex size-20 items-center justify-center rounded-[22px] border border-accent/40 bg-[linear-gradient(160deg,color-mix(in_oklab,var(--accent)_22%,transparent),transparent_70%)] shadow-[0_0_0_6px_color-mix(in_oklab,var(--accent)_6%,transparent),0_20px_60px_-12px_var(--accent)] backdrop-blur-md">
          <Icon size={30} strokeWidth={1.4} className="text-accent drop-shadow-[0_0_10px_var(--accent)]" />
        </span>
      </div>
      <p className="rise font-display text-[44px] leading-none tracking-[-0.015em]" style={{ '--i': 1 } as CSSProperties}>{title}</p>
      {children && <p className="rise mt-3 max-w-md text-[14px] leading-relaxed text-fg-3" style={{ '--i': 2 } as CSSProperties}>{children}</p>}
      {action && <div className="rise mt-6 flex gap-2" style={{ '--i': 3 } as CSSProperties}>{action}</div>}
    </div>
  )
  return (
    <div className="flex h-full min-h-32 flex-col items-center justify-center gap-1.5 p-6 text-center">
      <span className="mb-1.5 flex size-10 items-center justify-center rounded-xl border border-accent/25 bg-accent-soft"><Icon size={18} strokeWidth={1.5} className="text-accent" /></span>
      <p className="font-medium text-fg-2">{title}</p>
      {children && <p className="max-w-sm text-xs text-fg-3">{children}</p>}
      {action && <div className="mt-2 flex gap-2">{action}</div>}
    </div>
  )
}

export const Spinner = ({ label }: { label: string }) => (
  <div role="status" className="flex h-full items-center justify-center gap-2 text-xs text-fg-3"><LoaderCircle size={14} className="spin" />{label}</div>
)

export const Progress = ({ value, label }: { value: number; label: string }) => (
  <div role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} className="h-1 w-full overflow-hidden rounded-full bg-hover">
    <div className="h-full origin-left bg-accent transition-transform duration-300 ease-out-strong" style={{ transform: `scaleX(${value / 100})` }} />
  </div>
)

const GLYPHS = 'ABCDEFGHJKLMNOPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz#%&*+<>/'

/** Text that decodes itself: each letter cycles through glyphs, then locks in, left to right. */
export function Scramble({ text, ms = 650 }: { text: string; ms?: number }) {
  const [shown, setShown] = useState(text)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setShown(text)
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / ms)
      const done = Math.floor(p * text.length)
      setShown([...text].map((ch, i) => (i < done || ch === ' ' ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(''))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [text, ms])
  return <span aria-hidden>{shown}</span>
}

const PAGE_ICONS: Record<string, LucideIcon> = {
  Projects: FolderKanban, Styles: Palette, Media: Images, Animations: Shapes, Templates: LayoutTemplate,
  Clients: Users, Opportunities: Radar, Outreach: Send, Portfolio: Briefcase, Finances: PoundSterling, Settings
}

/**
 * A page: its title set large on the open sky, and its content on one floating glass card below.
 * Pages whose content is already made of cards pass bare, so cards never sit inside cards.
 */
export function Page({ title, actions, children, subtitle, bare, onBack, tabs }: {
  title: string; actions?: ReactNode; children: ReactNode; subtitle?: string; bare?: boolean; /** One level in: an arrow stands where the icon was. */ onBack?: () => void
  /** Pages that belong together share a header: their names are the title, and the way between them. */ tabs?: { label: string; on: boolean; onSelect: () => void }[]
}) {
  const Icon = PAGE_ICONS[title]
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="relative flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-4 px-8 pt-8 pb-6">
        <div className="rise flex min-w-0 items-center gap-5">
          {onBack ? <Tip label="Back"><button type="button" aria-label="Back" onClick={onBack} className="glass flex size-[60px] shrink-0 items-center justify-center rounded-full text-fg-2 transition-[color,transform] duration-150 hover:text-fg active:scale-[0.96]"><ArrowLeft size={22} /></button></Tip> : Icon && (
            <span aria-hidden className="glass relative flex size-[60px] shrink-0 items-center justify-center rounded-[18px]">
              <span className="absolute inset-0 rounded-[inherit] bg-[radial-gradient(circle_at_30%_20%,color-mix(in_oklab,var(--accent)_30%,transparent),transparent_70%)]" />
              <Icon size={26} strokeWidth={1.5} className="relative text-accent drop-shadow-[0_0_10px_color-mix(in_oklab,var(--accent)_70%,transparent)]" />
            </span>
          )}
          <div className="min-w-0">
            {tabs ? <>
              <h1 className="sr-only">{title}</h1>
              <div role="radiogroup" aria-label="Library section" className="-mb-2 flex flex-wrap items-baseline gap-x-7 font-display leading-[1.05] tracking-[-0.02em]">
                {tabs.map((t) => <button key={t.label} type="button" role="radio" aria-checked={t.on} onClick={t.onSelect}
                  className={cx('pb-2 text-[clamp(30px,3.5vw,56px)] transition-colors duration-200', t.on ? 'text-fg' : 'text-fg-4 hover:text-fg-2')}>{t.label}</button>)}
              </div>
            </> : <h1 className="-mb-2 truncate pb-2 font-display text-[56px] leading-[1.05] tracking-[-0.02em]">{title}</h1>}
            {subtitle && <p className="mt-2 truncate text-[14px] text-fg-2/80">{subtitle}</p>}
          </div>
        </div>
        <div className="rise flex shrink-0 flex-wrap items-center gap-2" style={{ '--i': 1 } as CSSProperties}>{actions}</div>
      </header>
      {bare ? <div className="min-h-0 flex-1 overflow-auto">{children}</div> : (
        <div className="rise min-h-0 flex-1 px-6 pb-2" style={{ '--i': 2 } as CSSProperties}>
          <div className="glass h-full overflow-auto rounded-[22px]">{children}</div>
        </div>
      )}
    </div>
  )
}
