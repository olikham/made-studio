/** The Library's header: Animations, Templates and Styles stand as one title, and the one you are on is lit. */
import type { ReactNode } from 'react'
import { openTemplates, useApp } from '../lib'
import { Input, Page } from '../ui'

const TABS = { Animations: () => useApp.getState().go('templates'), Templates: openTemplates, Styles: () => useApp.getState().go('styles') }

export function LibraryPage({ at, query, onQuery, children }: { at: keyof typeof TABS; query: string; onQuery: (query: string) => void; children: ReactNode }) {
  return (
    <Page title={at} tabs={Object.entries(TABS).map(([label, onSelect]) => ({ label, on: label === at, onSelect }))}
      actions={<Input type="search" aria-label="Search the library" placeholder="Search" className="!h-9 w-52 !rounded-full !px-4" value={query} onChange={(e) => onQuery(e.target.value)} />}>
      {children}
    </Page>
  )
}
/** The walls in it all hold tiles of one size. */
export const TILES = 'grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-5 gap-y-6'
export const TILE = 'lit-hover relative block aspect-video w-full overflow-hidden rounded-2xl bg-stage text-left outline-offset-4'
/** A round button over a picture, seen when the picture is pointed at. */
export const OVER = 'absolute top-3 right-3 z-10 opacity-0 transition-opacity duration-150 group-hover/tile:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100'
export const DOTS = 'inline-flex size-7 items-center justify-center rounded-full bg-[oklch(0_0_0/62%)] text-[oklch(0.95_0_0)] backdrop-blur-md hover:bg-[oklch(0_0_0/80%)]'
