/** Choosing a saved style by how it looks. The same cards in New video, the editor and the reference picker. */
import { Check, Palette, Plus } from 'lucide-react'
import { usable, untrained, type Style, type TrainingProgress } from '@shared/style'
import { cx, useApp } from './lib'
import { Button, Cover } from './ui'
import { Picture } from './workspace/reference-picker'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The name a style gets before it has a real one. */
export const UNNAMED = 'New style'

/** Where a style stands, in a few words: first whether videos can use it, then what is still open. */
export function standing(s: Style, progress?: TrainingProgress): string {
  if (progress) return 'Training'
  if (s.proposal?.stage === 'questions') return `${usable(s) ? 'Ready to use · ' : ''}${count(s.proposal.questions.length, 'question')} waiting`
  if (s.proposal) return 'Ready to use · changes to look over'
  const learnt = s.examples.filter((e) => e.learnt).length, fresh = untrained(s).length
  if (s.trainedAt) return `Trained on ${count(learnt, 'reference')}${fresh ? ` · ${fresh} new` : ''}`
  return usable(s) ? 'Written by hand' : s.examples.length ? 'Not trained yet · ready to train' : 'Not trained yet'
}

/** Asks for a new style's name on the Styles page. */
export function startNewStyle(): void {
  sessionStorage.setItem('new-style', '1')
  useApp.getState().go('styles')
  // The Styles page may be open already, so it would not look in the storage again.
  window.dispatchEvent(new Event('studio:new-style'))
}

export function StyleCard({ style, on, onToggle }: { style: Style; on: boolean; onToggle: () => void }) {
  const progress = useApp((s) => s.training[style.id])
  const shown = style.examples.filter((e) => e.url && (e.kind === 'image' || e.kind === 'video')).slice(0, 3)
  return (
    <button type="button" aria-pressed={on} aria-label={`${style.name} style`} data-style={style.name} onClick={onToggle}
      className={cx('block w-full overflow-hidden rounded-lg border text-left outline-offset-2 transition-colors duration-100', on ? 'border-transparent bg-accent-soft outline-2 outline-accent' : 'border-line-strong bg-raised/55 hover:border-fg-4 hover:bg-hover')}>
      <span className="relative flex aspect-[16/9] gap-px bg-stage">
        {shown.length ? shown.map((e) => <span key={e.id} className="relative min-w-0 flex-1 overflow-hidden"><Picture item={{ name: e.name, kind: e.kind as 'image' | 'video', url: e.url! }} /></span>)
          : <Cover name={style.name} className="size-full" />}
        {on && <span aria-hidden className="absolute top-2 left-2 flex h-6 items-center gap-1 rounded-full bg-accent pr-2.5 pl-2 text-xs font-medium text-on-accent"><Check size={13} strokeWidth={2.5} />Selected</span>}
      </span>
      <span className="block px-3 py-2">
        <span className="block truncate text-sm font-medium">{style.name}</span>
        <span className="mt-0.5 block truncate text-xs text-fg-3">{standing(style, progress)}</span>
      </span>
    </button>
  )
}

/** Every saved style as a card, and no style at all. Pressing the chosen one again leaves it chosen. */
export function StyleChoices({ styles, value, onChange, onNew, min = 180, label = 'Style' }: {
  styles: Style[]; value: string; onChange: (id: string) => void; onNew: () => void; min?: number; label?: string
}) {
  if (!styles.length) return (
    <div role="group" aria-label={label} className="flex items-center gap-3 rounded-lg border border-dashed border-line-strong px-4 py-3">
      <Palette size={18} strokeWidth={1.5} className="shrink-0 text-fg-3" />
      <p className="min-w-0 flex-1 text-xs text-fg-2">No styles yet. Make one from videos you love, and every video can follow it.</p>
      <Button icon={Plus} onClick={onNew}>Make a style</Button>
    </div>
  )
  const none = !value
  return (
    <div role="group" aria-label={label} data-testid="style-choices" className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))` }}>
      <button type="button" aria-pressed={none} onClick={() => onChange('')}
        className={cx('flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-lg border text-sm font-medium outline-offset-2 transition-colors duration-100',
          none ? 'border-transparent bg-accent-soft outline-2 outline-accent' : 'border-line-strong bg-raised/55 text-fg-2 hover:border-fg-4 hover:bg-hover hover:text-fg')}>
        {none && <Check size={16} strokeWidth={2.5} className="text-accent" />}No style
      </button>
      {styles.map((s) => <StyleCard key={s.id} style={s} on={s.id === value} onToggle={() => onChange(s.id)} />)}
    </div>
  )
}
