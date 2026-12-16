import { useState } from 'react'
import { askName } from '@shared/mode'
import { useApp } from '../lib'
import { Button, Dialog, Input } from '../ui'

/** The one question on first open. Skipping, Esc and closing all count as an answer, so it never comes back. */
export function Welcome() {
  const settings = useApp((s) => s.settings)
  const [name, setName] = useState('')
  if (!settings) return null
  const answer = (businessName: string) => void useApp.getState().saveSettings({ nameAsked: true, businessName })
  return (
    <Dialog open={askName(settings)} onClose={() => answer('')} width={420} title="What's your name or studio?"
      description="It goes on review pages and delivery notes."
      footer={<><Button variant="ghost" onClick={() => answer('')}>Skip</Button><Button variant="primary" disabled={!name.trim()} onClick={() => answer(name.trim())}>Save</Button></>}>
      <Input autoFocus aria-label="Your name or studio" maxLength={80} value={name} onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) answer(name.trim()) }} />
    </Dialog>
  )
}
