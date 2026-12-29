import { KeyRound } from 'lucide-react'
import { Button } from './ui'

/** Ask the header to open the profile window (where the Claude key is added). */
export const openProfile = () => window.dispatchEvent(new CustomEvent('ct-open-profile'))

/** Shown in place of Claude features until the person adds their own Anthropic API key. */
export function NeedsClaudeKey() {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-surface p-5 text-center">
      <KeyRound className="mx-auto mb-2 size-6 text-accent" />
      <p className="mb-1 font-medium">Add your own Claude API key</p>
      <p className="mb-3 text-sm text-muted">Claude runs on each person's own Anthropic account, so you only pay for what you use and nobody uses up someone else's credit.</p>
      <Button variant="primary" size="sm" onClick={openProfile}><KeyRound className="size-3.5" />Add my key</Button>
    </div>
  )
}
