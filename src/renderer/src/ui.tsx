/** Made Studio components: Base UI behaviour, our tokens. */
import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { Menu as BaseMenu } from '@base-ui/react/menu'
import { ContextMenu as BaseContext } from '@base-ui/react/context-menu'
import { Select as BaseSelect } from '@base-ui/react/select'
import { Switch as BaseSwitch } from '@base-ui/react/switch'
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip'
import { Check, ChevronDown, LoaderCircle, X, type LucideIcon } from 'lucide-react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { STATUS_LABELS, type ProjectStatus } from '@shared/types'
import { cx } from './lib'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:brightness-110 font-medium shadow-[inset_0_1px_0_oklch(1_0_0/18%)]',
  secondary: 'bg-raised text-fg border border-line hover:bg-hover hover:border-line-strong shadow-[inset_0_1px_0_oklch(1_0_0/3%)]',
  ghost: 'text-fg-2 hover:bg-hover hover:text-fg',
  danger: 'text-bad border border-line bg-raised hover:bg-hover hover:border-line-strong'
}

export function Button({ variant = 'secondary', size = 'md', icon: Icon, busy, className, children, ...props }:
  ComponentProps<'button'> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; icon?: LucideIcon; busy?: boolean }) {
  return (
    <button
      type="button" {...props} disabled={props.disabled || busy}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md transition-[background-color,border-color,filter,transform] duration-100 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45',
        size === 'sm' ? 'h-6 px-2 text-xs' : size === 'lg' ? 'h-8 px-3.5' : 'h-7 px-2.5', variants[variant], className)}
    >
      {busy ? <LoaderCircle size={14} className="spin" /> : Icon && <Icon size={14} strokeWidth={1.75} />}
      {children}
    </button>
  )
}

export function Tip({ label, keys, side = 'bottom', children }: { label: string; keys?: string; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactElement }) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side={side} sideOffset={6} className="z-60">
          <BaseTooltip.Popup className="pop flex items-center gap-2 rounded-md bg-raised px-2 py-1 text-xs text-fg shadow-(--shadow)">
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
        className={cx('inline-flex size-6.5 shrink-0 items-center justify-center rounded-sm transition-[background-color,transform] duration-100 active:scale-[0.94] disabled:pointer-events-none disabled:opacity-35',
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

const field = 'rounded-md border border-line bg-field px-2 text-fg placeholder:text-fg-4 transition-[border-color,box-shadow] duration-100 hover:border-line-strong focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-ring)] focus:outline-none disabled:opacity-45'
/** Fields fill their container unless the caller gives a width. */
const fill = (className?: string) => !/(^|\s)w-/.test(className ?? '') && 'w-full'
export const Input = ({ className, ...props }: ComponentProps<'input'>) => <input {...props} className={cx(field, 'h-7', fill(className), className)} />
export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => <textarea {...props} className={cx(field, 'resize-y py-1.5 leading-[19px]', fill(className), className)} />

export function Field({ label, hint, children, className, aside }: { label: string; hint?: string; children: ReactNode; className?: string; aside?: ReactNode }) {
  return (
    <div className={cx('flex min-w-0 flex-col gap-1', className)}>
      {/* The hint sits outside the label so the control's accessible name is just the label. */}
      <label className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center justify-between gap-2 text-xs font-medium text-fg-2">{label}{aside}</span>
        {children}
      </label>
      {hint && <span className="text-2xs text-fg-3">{hint}</span>}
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

const entries = (list: MenuEntry[], Item: typeof BaseMenu.Item) =>
  list.map((e, i) => e === 'separator' ? <div key={i} className="mx-1 my-1 h-px bg-line" /> : (
    <Item key={i} onClick={e.onSelect} disabled={e.disabled} className={cx(item, e.danger && 'text-bad')}>
      {e.icon && <e.icon size={14} strokeWidth={1.75} className={e.danger ? '' : 'text-fg-3'} />}
      <span className="flex-1 truncate">{e.label}</span>
      {e.keys && <Kbd>{e.keys}</Kbd>}
    </Item>
  ))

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

export function ContextMenu({ items, children, className }: { items: MenuEntry[]; children: ReactNode; className?: string }) {
  return (
    <BaseContext.Root>
      <BaseContext.Trigger className={className}>{children}</BaseContext.Trigger>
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

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span><span className="block text-fg">{label}</span>{hint && <span className="block text-2xs text-fg-3">{hint}</span>}</span>
      <BaseSwitch.Root checked={checked} onCheckedChange={onChange} className="mt-0.5 flex h-4 w-7 shrink-0 rounded-full border border-line-strong bg-chrome p-px transition-colors duration-150 data-[checked]:border-accent data-[checked]:bg-accent">
        <BaseSwitch.Thumb className="size-3 rounded-full bg-fg-3 transition-transform duration-150 ease-out-strong data-[checked]:translate-x-3 data-[checked]:bg-on-accent" />
      </BaseSwitch.Root>
    </label>
  )
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; label: string; options: { value: T; label: string; icon?: LucideIcon }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 rounded-md border border-line bg-field p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} aria-label={o.label}
          className={cx('flex h-5.5 items-center gap-1.5 rounded-sm px-2 text-xs transition-colors duration-100', value === o.value ? 'bg-hover text-fg shadow-[inset_0_0_0_1px_var(--line)]' : 'text-fg-3 hover:text-fg')}>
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
export const Status = ({ status }: { status: ProjectStatus }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-2"><StatusDot status={status} />{STATUS_LABELS[status]}</span>
)
export const STATUS_OPTIONS = (Object.keys(STATUS_LABELS) as ProjectStatus[]).map((value) => ({ value, label: STATUS_LABELS[value] }))

export function Empty({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-full min-h-32 flex-col items-center justify-center gap-1.5 p-6 text-center">
      <Icon size={20} strokeWidth={1.5} className="mb-1 text-fg-4" />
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

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-line px-5">
        <h1 className="truncate text-lg font-semibold tracking-[-0.015em]">{title}</h1>
        <div className="flex items-center gap-2">{actions}</div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </div>
  )
}
