import { useEffect, useState, type CSSProperties } from 'react'
import { Mark } from './shell'

let played = false

/** Once per launch: the mark ignites, the name resolves out of a blur, then the studio opens behind it. */
export function Intro() {
  const [show] = useState(() => !played && !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [gone, setGone] = useState(!show)
  useEffect(() => {
    played = true
    if (!show) return
    const t = setTimeout(() => setGone(true), 2300)
    return () => clearTimeout(t)
  }, [show])
  if (gone) return null
  const name = 'Made Studio'
  return (
    <div aria-hidden className="intro pointer-events-none fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-chrome">
      <div className="intro-burst absolute size-[900px] rounded-full" />
      <div className="intro-ring absolute size-40 rounded-full" />
      <div className="intro-mark relative scale-[2.6]"><Mark /></div>
      <p className="relative font-display text-[56px] leading-none tracking-[-0.015em]">
        {[...name].map((ch, i) => (
          <span key={i} className={'intro-letter inline-block' + (i > 4 ? ' italic text-fg-2' : '')} style={{ '--i': i } as CSSProperties}>{ch === ' ' ? ' ' : ch}</span>
        ))}
      </p>
    </div>
  )
}

export const introPlaying = () => !played
