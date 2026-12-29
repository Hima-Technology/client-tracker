import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'

/** Your own Anthropic API key: only a hint ("sk-ant-…a1b2") ever reaches the browser. */
export function useAiKey(userId: string | undefined) {
  const [hint, setHint] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [missingSetup, setMissingSetup] = useState(false)

  const load = useCallback(async () => {
    if (!userId) return
    const { data, error } = await supabase.from('ai_keys').select('hint').eq('user_id', userId).maybeSingle()
    setMissingSetup(!!error && /ai_keys|schema cache/i.test(error.message))
    setHint((data as { hint: string } | null)?.hint ?? null)
    setLoading(false)
  }, [userId])

  useEffect(() => {
    load()
    // Other windows of the app (e.g. the Claude tab) refresh when the key is saved or removed.
    window.addEventListener('ct-ai-key-changed', load)
    return () => window.removeEventListener('ct-ai-key-changed', load)
  }, [load])

  const save = useCallback(async (key: string) => {
    const { data, error } = await supabase.functions.invoke('ai-assist', { body: { action: 'save_key', key } })
    if (error) {
      let msg = error.message
      const ctx = (error as { context?: Response }).context
      if (ctx && typeof ctx.json === 'function') {
        try { msg = (await ctx.json()).error ?? msg } catch { /* keep the generic message */ }
      }
      if (/Failed to send a request|not found/i.test(msg)) {
        msg = 'The ai-assist function is not deployed on Supabase yet. A super admin deploys it under Edge Functions (see README).'
      }
      toast.error('Key not saved', { description: msg })
      return false
    }
    setHint((data as { hint: string }).hint)
    window.dispatchEvent(new Event('ct-ai-key-changed'))
    toast.success('Your Claude key is saved', { description: 'Claude now runs on your own Anthropic account.' })
    return true
  }, [])

  const remove = useCallback(async () => {
    const { error } = await supabase.rpc('remove_my_ai_key')
    if (error) { toast.error('Could not remove the key', { description: error.message }); return false }
    setHint(null)
    window.dispatchEvent(new Event('ct-ai-key-changed'))
    toast.success('Your Claude key was removed')
    return true
  }, [])

  return { hint, hasKey: !!hint, loading, missingSetup, save, remove, reload: load }
}
