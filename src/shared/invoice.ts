/** A printable invoice as a self-contained HTML page (no scripts, no remote resources), turned into a PDF in main. */
import type { Client, Invoice } from './business'

export interface InvoiceBusiness { name: string; email: string; website: string; address: string; paymentDetails: string; footer: string }
export interface InvoiceDocument {
  invoice: Invoice
  client: Pick<Client, 'name' | 'company' | 'email'> | null
  project: string | null
  business: InvoiceBusiness
  /** Paid so far, in the invoice's own currency. */
  paid: number
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const lines = (text: string) => escape(text.trim()).replace(/\r?\n/g, '<br>')

export function money(amount: number, currency: string): string {
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency, minimumFractionDigits: 2 }).format(amount) }
  catch { return `${amount.toFixed(2)} ${currency}` }
}

export const longDate = (iso: string) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '')

/** A safe file name for the saved PDF. */
export function invoiceFileName(d: Pick<InvoiceDocument, 'invoice' | 'client'>): string {
  const name = `Invoice ${d.invoice.number}${d.client ? ` - ${d.client.company || d.client.name}` : ''}`
  return `${name.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120)}.pdf`
}

export function invoiceHtml(d: InvoiceDocument): string {
  const { invoice: inv, client, business: b } = d
  const due = Math.max(0, Math.round((inv.amount - d.paid) * 100) / 100)
  const stamp = inv.status === 'void' ? 'Void' : inv.status === 'draft' ? 'Draft' : due === 0 ? 'Paid' : null
  const description = inv.note.trim() || (d.project ? `Video editing: ${d.project}` : 'Video editing')
  const contact = [b.email, b.website].filter(Boolean).map(escape).join(' &nbsp;·&nbsp; ')
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Invoice ${escape(inv.number)}</title>
<style>
  @page { size: A4; margin: 0 }
  * { box-sizing: border-box }
  body { margin: 0; font: 10pt/1.5 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; color: #17181a; font-variant-numeric: tabular-nums }
  .page { padding: 22mm 20mm 18mm; min-height: 297mm; display: flex; flex-direction: column }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12mm }
  .business { font-size: 9pt; color: #55585e }
  .business strong { display: block; font-size: 13pt; color: #17181a; font-weight: 600; margin-bottom: 1mm }
  h1 { margin: 0; font-size: 22pt; font-weight: 600; letter-spacing: -0.02em; text-align: right }
  .number { text-align: right; color: #55585e; font-size: 9.5pt }
  .meta { display: grid; grid-template-columns: 1fr auto; gap: 10mm; margin-top: 14mm }
  .label { font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.08em; color: #8a8d93; margin-bottom: 1mm }
  dl { margin: 0; display: grid; grid-template-columns: auto auto; column-gap: 8mm; row-gap: 1mm; font-size: 9.5pt }
  dt { color: #8a8d93 } dd { margin: 0; text-align: right }
  table { width: 100%; border-collapse: collapse; margin-top: 12mm }
  th { text-align: left; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.08em; color: #8a8d93; font-weight: 500; padding: 0 0 2mm; border-bottom: 1px solid #d9dbde }
  td { padding: 3.5mm 0; border-bottom: 1px solid #ececee; vertical-align: top }
  .right { text-align: right }
  .totals { margin-left: auto; width: 72mm; margin-top: 5mm; font-size: 9.5pt }
  .totals div { display: flex; justify-content: space-between; padding: 1.2mm 0 }
  .totals .due { border-top: 1.5px solid #17181a; margin-top: 1.5mm; padding-top: 2.5mm; font-size: 12pt; font-weight: 600 }
  .stamp { display: inline-block; margin-top: 2mm; padding: 0.5mm 2.5mm; border: 1.2px solid currentColor; border-radius: 1mm; font-size: 8pt; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; color: ${inv.status === 'void' ? '#b4232c' : due === 0 && inv.status === 'sent' ? '#1d7a46' : '#8a8d93'} }
  .payment { margin-top: 14mm; font-size: 9.5pt; max-width: 110mm }
  footer { margin-top: auto; padding-top: 10mm; font-size: 8.5pt; color: #8a8d93; border-top: 1px solid #ececee }
</style></head>
<body><div class="page">
  <header>
    <div class="business"><strong>${escape(b.name || 'Invoice')}</strong>${b.address.trim() ? `${lines(b.address)}<br>` : ''}${contact}</div>
    <div><h1>Invoice</h1><div class="number">${escape(inv.number)}</div>${stamp ? `<div class="right"><span class="stamp">${stamp}</span></div>` : ''}</div>
  </header>
  <section class="meta">
    <div>
      <div class="label">Bill to</div>
      ${client ? `<div><strong>${escape(client.company || client.name)}</strong></div>${client.company && client.name ? `<div>${escape(client.name)}</div>` : ''}${client.email ? `<div>${escape(client.email)}</div>` : ''}` : '<div>—</div>'}
    </div>
    <dl>
      <dt>Issued</dt><dd>${escape(longDate(inv.issuedAt))}</dd>
      ${inv.dueAt ? `<dt>Due</dt><dd>${escape(longDate(inv.dueAt))}</dd>` : ''}
      ${d.project ? `<dt>Project</dt><dd>${escape(d.project)}</dd>` : ''}
    </dl>
  </section>
  <table>
    <thead><tr><th>Description</th><th class="right">Amount</th></tr></thead>
    <tbody><tr><td>${lines(description)}</td><td class="right">${money(inv.amount, inv.currency)}</td></tr></tbody>
  </table>
  <div class="totals">
    <div><span>Total</span><span>${money(inv.amount, inv.currency)}</span></div>
    ${d.paid > 0 ? `<div><span>Paid</span><span>−${money(Math.min(d.paid, inv.amount), inv.currency)}</span></div>` : ''}
    <div class="due"><span>${inv.status === 'void' ? 'Nothing due' : 'Amount due'}</span><span>${money(inv.status === 'void' ? 0 : due, inv.currency)}</span></div>
  </div>
  ${b.paymentDetails.trim() && inv.status !== 'void' && due > 0 ? `<section class="payment"><div class="label">How to pay</div>${lines(b.paymentDetails)}</section>` : ''}
  <footer>${b.footer.trim() ? lines(b.footer) : `Thank you for your business.`}</footer>
</div></body></html>`
}

/** The next number in the MBO-YYYY-NNN series. */
export function nextInvoiceNumber(invoices: Pick<Invoice, 'number'>[], year = new Date().getFullYear()): string {
  const used = invoices.map((i) => new RegExp(`^MBO-${year}-(\\d+)$`).exec(i.number)?.[1]).filter(Boolean).map(Number)
  return `MBO-${year}-${String((used.length ? Math.max(...used) : 0) + 1).padStart(3, '0')}`
}

/**
 * What is still to invoice for a project at delivery: its price less every invoice already raised for it
 * (drafts included, void ones not). `linked` adds invoices tied to it another way, such as the deposit
 * written when its proposal was accepted. Null when nothing is left.
 */
export function balanceToInvoice(price: number, projectId: string, invoices: Pick<Invoice, 'id' | 'projectId' | 'amount' | 'status' | 'rate'>[], linked: string[] = []): number | null {
  if (!(price > 0)) return null
  // Invoices in another currency count at their recorded rate (the project price is in pounds).
  const raised = invoices.filter((i) => i.status !== 'void' && (i.projectId === projectId || linked.includes(i.id))).reduce((sum, i) => sum + i.amount * (i.rate || 1), 0)
  const left = Math.round((price - raised) * 100) / 100
  return left >= 0.01 ? left : null
}
