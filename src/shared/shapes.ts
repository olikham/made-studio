/** The three shapes a video starts from, and what each one means. Pure. */
import { FORMATS, type FormatId } from './types'

export type Shape = 'tall' | 'wide' | 'square'
export const SHAPES: { id: Shape; label: string }[] = [{ id: 'tall', label: 'Tall' }, { id: 'wide', label: 'Wide' }, { id: 'square', label: 'Square' }]

export const shapeOf = (width: number, height: number): Shape => (width === height ? 'square' : width > height ? 'wide' : 'tall')

const USUAL: Record<Shape, FormatId> = { tall: 'tiktok', wide: 'youtube', square: 'square' }

/** The format a shape makes: the one set as default in Settings when it has that shape, else the usual one. */
export function formatFor(shape: Shape, preferred: FormatId): FormatId {
  const f = FORMATS[preferred]
  return preferred !== 'custom' && shapeOf(f.width, f.height) === shape ? preferred : USUAL[shape]
}

/** "Untitled", then "Untitled 2" and so on: the first not taken. */
export function freeName(taken: string[], base = 'Untitled'): string {
  const used = new Set(taken.map((t) => t.trim().toLowerCase()))
  let name = base
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`
  return name
}
