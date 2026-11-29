import type { Page as PageId } from '../lib'
import { NAV } from '../shell'
import { Empty, Page } from '../ui'

const PLANNED: Partial<Record<PageId, string>> = {
  templates: 'Saving compositions and components as reusable, parameterised templates. Until then, duplicate a project to reuse it, and ask an agent to use the HyperFrames registry.',
  clients: 'Client records, brand kits, retainers and payment status. For now, set the client name, brand guidelines and price on each project.',
  opportunities: 'Tracking and analysing job listings you import from Discord.',
  outreach: 'Prospects, follow-ups and CSV import and export. Your existing Google Sheets CRM is not read or changed.',
  portfolio: 'Choosing publish-ready pieces and tracking client permission. Your website is not changed.',
  finances: 'Payments, expenses, profit and time tracking. Home currently shows only booked project value, never money received.'
}

export function Unavailable({ page }: { page: PageId }) {
  const item = NAV.find((n) => n.page === page)!
  return (
    <Page title={item.label}>
      <Empty icon={item.icon} title={`${item.label} is not built yet`}>
        Planned for phase {item.phase}: {PLANNED[page]}
      </Empty>
    </Page>
  )
}
