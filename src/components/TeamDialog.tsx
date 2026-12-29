import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { Profile } from '@/lib/types'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { displayName } from '@/lib/utils'
import { Avatar, Button, ConfirmDialog, Dialog } from './ui'

/** Super admins see everyone on the team and can make someone else an admin. */
export function TeamDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session } = useAuth()
  const { profiles, isAdmin, setRole, setActive } = useData()
  const [removing, setRemoving] = useState<Profile | null>(null)
  const people = [...profiles.values()].sort((a, b) =>
    Number(b.role === 'admin') - Number(a.role === 'admin') || displayName(a).localeCompare(displayName(b)))
  const admins = people.filter(p => p.role === 'admin' && p.is_active).length

  return (
    <Dialog open={open} onClose={onClose} title="Team & roles" className="max-w-lg"
      description="Super admins set the weekly team goals and can manage every project."
      footer={<Button onClick={onClose}>Done</Button>}>
      <ul className="divide-y divide-line">
        {people.map(p => {
          const admin = p.role === 'admin'
          const last = admin && admins <= 1
          return (
            <li key={p.id} className="flex items-center gap-3 py-2.5">
              <Avatar profile={p} size="md" className="ring-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {displayName(p)}{p.id === session?.user.id && <span className="text-muted"> (you)</span>}
                </p>
                <p className="truncate text-xs text-muted">{p.email}{!p.is_active && ' · no access'}</p>
              </div>
              {admin && <span className="flex items-center gap-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent"><ShieldCheck className="size-3" />Super admin</span>}
              {isAdmin && p.is_active && (
                <Button size="sm" variant="ghost" disabled={last} title={last ? 'The team needs at least one super admin' : undefined}
                  onClick={() => setRole(p.id, admin ? 'member' : 'admin')}>
                  {admin ? 'Remove admin' : 'Make admin'}
                </Button>
              )}
              {isAdmin && p.id !== session?.user.id && (p.is_active ? (
                <Button size="sm" variant="ghost" className="hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setRemoving(p)}>Remove</Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setActive(p.id, true)}>Restore</Button>
              ))}
            </li>
          )
        })}
      </ul>
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)}
        title={`Remove ${displayName(removing)} from the team?`}
        description="They can no longer use the CRM or get reminders. Their clients, history and tasks stay, so you can still see who did what. You can restore them here later."
        confirmLabel="Remove"
        onConfirm={async () => { if (removing) await setActive(removing.id, false); setRemoving(null) }} />
    </Dialog>
  )
}
