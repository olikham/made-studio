import { useEffect, useRef, useState } from 'react'
import { Eraser, MessageSquarePlus, MoveUpRight, Pen, Redo2, Square, Trash2, Undo2 } from 'lucide-react'
import { api, attempt, cx, timecode } from '../lib'
import { Button, Dialog, IconButton, Input, Kbd, Segmented, Tip } from '../ui'
import { useWork } from './store'

type Tool = 'note' | 'box' | 'arrow' | 'pen'
interface Shape { tool: Tool; colour: string; points: [number, number][]; note?: string }

/**
 * Mark colours are part of the image sent to the agent, not the interface, so they are fixed
 * high-visibility values rather than theme tokens.
 */
const COLOURS = [{ name: 'Red', value: '#ff3b30' }, { name: 'Yellow', value: '#ffd60a' }, { name: 'Cyan', value: '#32d4ff' }, { name: 'White', value: '#ffffff' }]
const KEYS: Record<string, Tool> = { n: 'note', b: 'box', a: 'arrow', p: 'pen' }

/** Where on the frame a point is, in words the agent can use alongside the image. */
export function region(x: number, y: number, w: number, h: number): string {
  const row = y < h / 3 ? 'top' : y < (2 * h) / 3 ? 'middle' : 'bottom'
  const col = x < w / 3 ? 'left' : x < (2 * w) / 3 ? 'centre' : 'right'
  return row === 'middle' && col === 'centre' ? 'centre' : `${row} ${col}`
}

/** The text added to the instruction: one numbered line per note, matching the numbers on the frame. */
export function notesText(shapes: Shape[], w: number, h: number, file: string, time: number | null): string {
  const notes = shapes.filter((s) => s.tool === 'note')
  if (!notes.length) return ''
  const lines = notes.map((s, i) => `${i + 1}. (${region(s.points[0][0], s.points[0][1], w, h)}) ${s.note?.trim() || 'see the mark'}`)
  return `Notes on the annotated frame ${file.split('/').pop()}${time !== null ? ` at ${timecode(time)}` : ''} (numbers match the marks):\n${lines.join('\n')}`
}

export function Annotate({ url, time, onClose }: { url: string | null; time?: number | null; onClose: () => void }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [shapes, setShapes] = useState<Shape[]>([])
  const [undone, setUndone] = useState<Shape[]>([])
  const [tool, setTool] = useState<Tool>('note')
  const [colour, setColour] = useState(COLOURS[0].value)
  const [saving, setSaving] = useState(false)
  const drawing = useRef<Shape | null>(null)
  const noteInputs = useRef<(HTMLInputElement | null)[]>([])

  useEffect(() => {
    setShapes([]); setUndone([]); setImage(null)
    if (!url) return
    const next = new Image()
    next.crossOrigin = 'anonymous'
    next.onload = () => setImage(next)
    next.src = url
  }, [url])

  const paint = (list: Shape[]) => {
    if (!canvas || !image) return
    const c = canvas.getContext('2d')!
    c.drawImage(image, 0, 0)
    const width = Math.max(4, image.width / 180)
    c.lineWidth = width
    c.lineCap = c.lineJoin = 'round'
    let n = 0
    for (const s of list) {
      const [a, b] = [s.points[0], s.points[s.points.length - 1]]
      c.strokeStyle = c.fillStyle = s.colour
      c.beginPath()
      if (s.tool === 'note') {
        n++
        const r = width * 4.5
        c.arc(a[0], a[1], r, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = s.colour === '#ffffff' || s.colour === '#ffd60a' ? '#000000' : '#ffffff'
        c.font = `600 ${Math.round(r * 1.2)}px Inter, system-ui, sans-serif`
        c.textAlign = 'center'; c.textBaseline = 'middle'
        c.fillText(String(n), a[0], a[1] + r * 0.05)
        continue
      }
      if (s.tool === 'box') c.rect(a[0], a[1], b[0] - a[0], b[1] - a[1])
      else if (s.tool === 'pen') s.points.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)))
      else {
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
        c.moveTo(...a); c.lineTo(...b)
        for (const side of [-0.5, 0.5]) { c.moveTo(...b); c.lineTo(b[0] - width * 6 * Math.cos(angle + side), b[1] - width * 6 * Math.sin(angle + side)) }
      }
      c.stroke()
    }
  }
  useEffect(() => paint(shapes), [canvas, image, shapes])

  const point = (e: React.PointerEvent): [number, number] => {
    const rect = canvas!.getBoundingClientRect()
    return [((e.clientX - rect.left) / rect.width) * canvas!.width, ((e.clientY - rect.top) / rect.height) * canvas!.height]
  }
  const commit = (s: Shape) => { setShapes((list) => [...list, s]); setUndone([]) }
  const undo = () => { if (!shapes.length) return; setUndone([...undone, shapes[shapes.length - 1]]); setShapes(shapes.slice(0, -1)) }
  const redo = () => { if (!undone.length) return; setShapes([...shapes, undone[undone.length - 1]]); setUndone(undone.slice(0, -1)) }
  const notes = shapes.filter((s) => s.tool === 'note')
  const setNote = (index: number, note: string) => {
    let i = -1
    setShapes(shapes.map((s) => (s.tool === 'note' && ++i === index ? { ...s, note } : s)))
  }
  const removeNote = (index: number) => {
    let i = -1
    setShapes(shapes.filter((s) => !(s.tool === 'note' && ++i === index)))
  }

  const save = async () => {
    setSaving(true)
    const projectId = useWork.getState().projectId
    const saved = await attempt(() => api('frames.save', { projectId, dataUrl: canvas!.toDataURL('image/png') }), 'Could not save the annotation')
    setSaving(false)
    if (!saved) return
    const work = useWork.getState()
    work.attach(saved)
    const text = notesText(shapes, canvas!.width, canvas!.height, saved.relPath, time ?? null)
    if (text) useWork.setState({ draft: work.draft.trim() ? `${work.draft.trim()}\n\n${text}` : text })
    onClose()
  }

  const keys = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea')) return
    const key = e.key.toLowerCase()
    if (e.ctrlKey && key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
    else if (e.ctrlKey && key === 'y') { e.preventDefault(); redo() }
    else if (!e.ctrlKey && !e.altKey && KEYS[key]) { e.preventDefault(); setTool(KEYS[key]) }
  }

  return (
    <Dialog open={!!url} onClose={onClose} width={980} title="Annotate frame"
      description="Place numbered notes or draw marks. Notes are added to your instruction; the marked frame is attached."
      footer={<>
        <Segmented label="Drawing tool" value={tool} onChange={setTool} options={[
          { value: 'note', label: 'Note', icon: MessageSquarePlus }, { value: 'box', label: 'Box', icon: Square },
          { value: 'arrow', label: 'Arrow', icon: MoveUpRight }, { value: 'pen', label: 'Pen', icon: Pen }]} />
        <div role="radiogroup" aria-label="Mark colour" className="flex items-center gap-1 pl-1">
          {COLOURS.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={colour === c.value} aria-label={c.name} onClick={() => setColour(c.value)}
              className={cx('size-5 rounded-full border border-line-strong', colour === c.value && 'ring-2 ring-accent ring-offset-1 ring-offset-raised')} style={{ background: c.value }} />
          ))}
        </div>
        <IconButton label="Undo" keys="Ctrl+Z" icon={Undo2} disabled={!shapes.length} onClick={undo} />
        <IconButton label="Redo" keys="Ctrl+Shift+Z" icon={Redo2} disabled={!undone.length} onClick={redo} />
        <IconButton label="Clear all marks" icon={Eraser} disabled={!shapes.length} onClick={() => { setUndone([...undone, ...[...shapes].reverse()]); setShapes([]) }} />
        <span className="flex-1" />
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={saving} disabled={!image} onClick={save}>Attach to prompt</Button>
      </>}>
      <div className="flex gap-3" onKeyDown={keys} tabIndex={-1}>
        <div className="flex min-w-0 flex-1 justify-center">
          {image ? <canvas ref={setCanvas} width={image.width} height={image.height} aria-label="Frame to annotate" data-testid="annotate-canvas"
            className="max-h-[62vh] max-w-full cursor-crosshair touch-none rounded-sm"
            onPointerDown={(e) => {
              if (tool === 'note') {
                commit({ tool, colour, points: [point(e)], note: '' })
                // Focus the new note's field so typing continues straight away.
                setTimeout(() => noteInputs.current[notes.length]?.focus(), 0)
                return
              }
              e.currentTarget.setPointerCapture(e.pointerId)
              drawing.current = { tool, colour, points: [point(e)] }
            }}
            onPointerMove={(e) => { const s = drawing.current; if (!s) return; s.points.push(point(e)); paint([...shapes, s]) }}
            onPointerUp={() => { const s = drawing.current; drawing.current = null; if (s && s.points.length > 1) commit(s) }} />
            : <div className="skeleton h-80 w-full rounded-sm" />}
        </div>
        <aside className="flex w-60 shrink-0 flex-col gap-2" aria-label="Notes">
          <h3 className="label">Notes</h3>
          {notes.length ? (
            <ol className="flex flex-col gap-1.5" data-testid="annotate-notes">
              {notes.map((s, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span className="tnum flex size-5 shrink-0 items-center justify-center rounded-full text-2xs font-semibold" style={{ background: s.colour, color: s.colour === '#ffffff' || s.colour === '#ffd60a' ? '#000' : '#fff' }}>{i + 1}</span>
                  <Input ref={(el) => { noteInputs.current[i] = el }} aria-label={`Note ${i + 1}`} className="!h-7" placeholder="What should change here" value={s.note ?? ''}
                    onChange={(e) => setNote(i, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() } }} />
                  <IconButton label={`Remove note ${i + 1}`} icon={Trash2} onClick={() => removeNote(i)} />
                </li>
              ))}
            </ol>
          ) : <p className="text-xs text-fg-3">Choose Note and click the frame to place a numbered note.</p>}
          <span className="flex-1" />
          <Tip label="Tools: N note, B box, A arrow, P pen">
            <p className="text-2xs text-fg-4"><Kbd>N</Kbd> <Kbd>B</Kbd> <Kbd>A</Kbd> <Kbd>P</Kbd> switch tools</p>
          </Tip>
        </aside>
      </div>
    </Dialog>
  )
}
