/** Chooses videos to split into animations, from the Reference videos folder of the asset library or from the computer. */
import { useMemo, useState } from 'react'
import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { Clapperboard, Search, Upload, X } from 'lucide-react'
import { matches, videoChoices } from '@shared/reference-picker'
import { Button, Empty, IconButton, Input } from '../ui'
import { Rows, Tile, Viewer } from '../workspace/reference-picker'
import { useLibrary } from './asset-library'
import { count } from './parts-ui'

/** As many as the app takes in one go. */
const MOST = 20
interface Props { onAdd: (paths: string[]) => Promise<boolean>; /** Opens the Windows file box instead. */ onComputer: () => void; onClose: () => void }

function Contents({ onAdd, onComputer, onClose, viewing, setViewing }: Props & { viewing: string | null; setViewing: (key: string | null) => void }) {
  const { items: library } = useLibrary(), videos = useMemo(() => videoChoices(library ?? []), [library])
  const [query, setQuery] = useState(''), [chosen, setChosen] = useState<ReadonlySet<string>>(new Set()), [busy, setBusy] = useState(false)
  const shown = videos.filter((v) => matches(v, query)), usable = shown.filter((v) => !v.unusable), picked = videos.filter((v) => chosen.has(v.key) && v.path)
  const toggle = (key: string) => setChosen((c) => { const next = new Set(c); if (!next.delete(key)) next.add(key); return next })
  const add = async () => { setBusy(true); const done = await onAdd(picked.map((v) => v.path!)); setBusy(false); if (done) onClose() }
  const at = usable.findIndex((v) => v.key === viewing), computer = <Button icon={Upload} onClick={onComputer}>From computer</Button>

  return (
    <div className="flex h-full min-h-0 flex-col rounded-[inherit]">
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line px-5">
        <BaseDialog.Title className="min-w-0 flex-1 truncate text-lg font-semibold tracking-[-0.01em]">Choose videos to split into animations</BaseDialog.Title>
        <div className="relative w-56 min-w-32 shrink">
          <Search size={14} aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 z-10 -translate-y-1/2 text-fg-3" />
          <Input aria-label="Search references" placeholder="Search names and tags" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full !pl-8" />
        </div>
        {computer}
        <IconButton label="Close" icon={X} onClick={onClose} />
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-5">
        {shown.length ? (
          <section aria-label="Reference videos">
            <h3 className="mb-2.5 text-base font-semibold tracking-[-0.01em]">Reference videos <span className="tnum text-xs font-normal text-fg-3">{shown.length}</span></h3>
            <Rows label="Reference videos">{shown.map((v) => <Tile key={v.key} item={v} unusable={v.unusable} on={chosen.has(v.key)} onToggle={() => toggle(v.key)} onView={() => setViewing(v.key)} />)}</Rows>
          </section>
        ) : library === null ? <div className="flex gap-3">{[1.78, 0.56, 1.78].map((r, i) => <div key={i} className="skeleton h-70 rounded-lg" style={{ aspectRatio: r }} />)}</div>
          : query.trim() ? <Empty icon={Search} title={`Nothing matches “${query.trim()}”`} />
            : <Empty icon={Clapperboard} title="No reference videos yet" action={computer}>Videos in your asset library under Reference videos show here.</Empty>}
      </div>
      <footer className="flex h-14 shrink-0 items-center gap-3 border-t border-line px-5">
        <p className="tnum min-w-0 truncate text-xs text-fg-2" role="status">{picked.length > MOST ? `Choose up to ${MOST} at a time` : picked.length ? `${picked.length} chosen` : 'None chosen'}</p>
        <span className="flex-1" />
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" size="lg" busy={busy} disabled={!picked.length || picked.length > MOST} onClick={() => void add()}>{picked.length ? `Split ${count(picked.length, 'video')}` : 'Choose videos'}</Button>
      </footer>
      {at >= 0 && <Viewer item={usable[at]} on={chosen.has(usable[at].key)} position={`${at + 1} of ${usable.length}`} onToggle={() => toggle(usable[at].key)} onBack={() => setViewing(null)} onStep={(by) => setViewing(usable[(at + by + usable.length) % usable.length].key)} />}
    </div>
  )
}

export function VideoPicker({ open, ...rest }: Props & { open: boolean }) {
  const [viewing, setViewing] = useState<string | null>(null)
  const close = () => { setViewing(null); rest.onClose() }
  return (
    // Escape steps back from a full-size view first, then closes.
    <BaseDialog.Root open={open} onOpenChange={(o) => { if (!o) (viewing ? setViewing(null) : close()) }}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="scrim fixed inset-0 z-40 bg-[oklch(0_0_0/65%)]" />
        <BaseDialog.Popup data-testid="video-picker" className="modal fixed inset-x-8 top-11 bottom-6 z-50 rounded-lg bg-panel shadow-(--shadow) outline-none">
          <Contents {...rest} onClose={close} viewing={viewing} setViewing={setViewing} />
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  )
}
