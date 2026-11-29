import { useEffect, useRef, useState } from 'react'
import { MoveUpRight, Pen, Square, Undo2 } from 'lucide-react'
import { api, attempt } from '../lib'
import { Button, Dialog, IconButton, Segmented } from '../ui'
import { useWork } from './store'

type Tool = 'box' | 'arrow' | 'pen'
interface Shape { tool: Tool; points: [number, number][] }

export function Annotate({ url, onClose }: { url: string | null; onClose: () => void }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [shapes, setShapes] = useState<Shape[]>([])
  const [tool, setTool] = useState<Tool>('box')
  const [saving, setSaving] = useState(false)
  const drawing = useRef<Shape | null>(null)

  useEffect(() => {
    setShapes([])
    setImage(null)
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
    // A fixed high-visibility mark: it is part of the image sent to the agent, not the interface.
    c.strokeStyle = '#ff3b30'
    for (const s of list) {
      const [a, b] = [s.points[0], s.points[s.points.length - 1]]
      c.beginPath()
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

  const save = async () => {
    setSaving(true)
    const projectId = useWork.getState().projectId
    const saved = await attempt(() => api('frames.save', { projectId, dataUrl: canvas!.toDataURL('image/png') }), 'Could not save the annotation')
    setSaving(false)
    if (saved) { useWork.getState().attach(saved); onClose() }
  }

  return (
    <Dialog open={!!url} onClose={onClose} width={760} title="Annotate frame" description="Mark what should change, then attach it to your next instruction."
      footer={<>
        <Segmented label="Drawing tool" value={tool} onChange={setTool} options={[{ value: 'box', label: 'Box', icon: Square }, { value: 'arrow', label: 'Arrow', icon: MoveUpRight }, { value: 'pen', label: 'Pen', icon: Pen }]} />
        <IconButton label="Undo last mark" icon={Undo2} disabled={!shapes.length} onClick={() => setShapes(shapes.slice(0, -1))} />
        <span className="flex-1" />
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={saving} disabled={!image} onClick={save}>Attach to prompt</Button>
      </>}>
      <div className="flex justify-center">
        {image ? <canvas ref={setCanvas} width={image.width} height={image.height} className="max-h-[62vh] max-w-full cursor-crosshair touch-none rounded-sm"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = { tool, points: [point(e)] } }}
          onPointerMove={(e) => { const s = drawing.current; if (!s) return; s.points.push(point(e)); paint([...shapes, s]) }}
          onPointerUp={() => { const s = drawing.current; drawing.current = null; if (s && s.points.length > 1) setShapes([...shapes, s]) }} />
          : <div className="skeleton h-80 w-full rounded-sm" />}
      </div>
    </Dialog>
  )
}
