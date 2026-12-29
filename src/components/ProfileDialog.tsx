import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/useAuth'
import { useData } from '@/hooks/useData'
import { supabase } from '@/lib/supabase'
import { Bot, ExternalLink } from 'lucide-react'
import { useAiKey } from '@/hooks/useAiKey'
import { Button, Dialog, Field, Input } from './ui'

export function ProfileDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session } = useAuth()
  const { profiles, reload } = useData()
  const me = session ? profiles.get(session.user.id) : undefined
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) { setName(me?.full_name ?? ''); setPassword('') }
  }, [open, me?.full_name])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!session) return
    setBusy(true)
    let ok = true
    if (name.trim() !== (me?.full_name ?? '')) {
      const { error } = await supabase.from('profiles').update({ full_name: name.trim() }).eq('id', session.user.id)
      if (error) { ok = false; toast.error('Could not update name', { description: error.message }) }
    }
    if (password) {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) { ok = false; toast.error('Could not set password', { description: error.message }) }
    }
    setBusy(false)
    if (ok) {
      toast.success('Profile saved')
      await reload()
      onClose()
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Your profile" description={session?.user.email}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Display name" htmlFor="p-name">
          <Input id="p-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Lion" autoFocus />
        </Field>
        <Field label="New password" htmlFor="p-pass" hint="Optional. Set one to sign in without a magic link.">
          <Input id="p-pass" type="password" minLength={8} autoComplete="new-password"
            value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters" />
        </Field>
        <div className="mt-1 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy}>Save</Button>
        </div>
      </form>
      <ClaudeKeySection userId={session?.user.id} />
    </Dialog>
  )
}

/** Each person adds their own Anthropic API key, so Claude use is billed to them. */
function ClaudeKeySection({ userId }: { userId: string | undefined }) {
  const { hint, loading, missingSetup, save, remove } = useAiKey(userId)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!key.trim()) return
    setBusy(true)
    if (await save(key)) setKey('')
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="mt-5 border-t border-line pt-4">
      <p className="mb-1 flex items-center gap-2 text-sm font-semibold"><Bot className="size-4 text-accent" />Claude API key</p>
      <p className="mb-3 text-xs text-muted">
        Claude features run on your own Anthropic account, so each person pays for their own use.
        Create a key at{' '}
        <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 text-accent hover:underline">
          platform.claude.com<ExternalLink className="size-3" />
        </a>{' '}
        (a Claude Console account, separate from claude.ai) and add some credit there. Your key is stored encrypted and is never shown again.
      </p>
      {missingSetup ? (
        <p className="text-xs text-amber-600 dark:text-amber-400">Ask a super admin to run <code>20270101000000_personal_ai_keys.sql</code> in Supabase first.</p>
      ) : (
        <>
          {!loading && (
            <p className="mb-2 text-sm">{hint ? <>Saved: <code className="rounded bg-surface-2 px-1">{hint}</code></> : <span className="text-muted">No key yet — Claude features are off for you.</span>}</p>
          )}
          <div className="flex gap-2">
            <Input type="password" autoComplete="off" spellCheck={false} value={key} onChange={e => setKey(e.target.value)}
              placeholder={hint ? 'Paste a new key to replace it' : 'sk-ant-…'} aria-label="Anthropic API key" className="flex-1 font-mono text-xs" />
            <Button type="submit" variant="primary" loading={busy} disabled={!key.trim()}>{hint ? 'Replace' : 'Save key'}</Button>
          </div>
          {hint && (
            <Button size="sm" variant="ghost" className="mt-2 hover:bg-rose-500/10 hover:text-rose-600" onClick={() => remove()}>Remove my key</Button>
          )}
        </>
      )}
    </form>
  )
}
