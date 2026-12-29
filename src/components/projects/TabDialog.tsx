import { useEffect, useState, type FormEvent } from 'react'
import { useProjects } from '@/hooks/useProjects'
import { TAB_ICONS } from '@/lib/projects'
import type { Tab } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button, Dialog, Field, Input } from '../ui'

/** Create a new tab, or rename an existing one. */
export function TabDialog({ open, tab, onClose, onCreated }: {
  open: boolean; tab?: Tab | null; onClose: () => void; onCreated?: (t: Tab) => void
}) {
  const { tabs, createTab, updateTab, needsSetup, reload } = useProjects()
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('folder')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) { setName(tab?.name ?? ''); setIcon(tab?.icon ?? 'lightbulb') }
  }, [open, tab])

  const taken = tabs.some(t => t.id !== tab?.id && t.name.trim().toLowerCase() === name.trim().toLowerCase())

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (!name.trim() || taken) return
    setBusy(true)
    if (tab) {
      if (await updateTab(tab.id, { name: name.trim(), icon })) onClose()
    } else {
      const t = await createTab(name, icon)
      if (t) { onCreated?.(t); onClose() }
    }
    setBusy(false)
  }

  if (needsSetup) {
    return (
      <Dialog open={open} onClose={onClose} title="One-time database update needed"
        description="Tabs, projects and task boards need new tables in Supabase."
        footer={<>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={() => reload()}>I've run them, check again</Button>
        </>}>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted">
          <li>Open your project on <b className="text-fg">supabase.com</b> → <b className="text-fg">SQL Editor</b> → New query.</li>
          <li>Paste and run <code className="text-fg">supabase/migrations/20261221000000_projects.sql</code>.</li>
          <li>Then paste and run <code className="text-fg">supabase/migrations/20261222000000_task_columns.sql</code>.</li>
          <li>Then <code className="text-fg">supabase/migrations/20261223000000_unique_tab_names.sql</code>.</li>
          <li>Then <code className="text-fg">supabase/migrations/20261224000000_tab_stages.sql</code>.</li>
          <li>Then <code className="text-fg">supabase/migrations/20261225000000_pipeline_stages.sql</code>.</li>
          <li>Then <code className="text-fg">supabase/migrations/20261226000000_client_tasks.sql</code>.</li>
          <li>Then <code className="text-fg">supabase/migrations/20261229000000_team_goals.sql</code>.</li>
          <li>Then <code className="text-fg">supabase/migrations/20261230000000_goal_reminders.sql</code>.</li>
          <li>Then <code className="text-fg">supabase/migrations/20261231000000_ai_assist.sql</code>.</li>
          <li>Come back and press “check again”.</li>
        </ol>
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onClose={onClose} title={tab ? 'Edit tab' : 'New tab'}
      description={tab ? undefined : 'A tab is a shared section for a group of projects, e.g. “Innovative Projects”.'}
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!name.trim() || taken} onClick={() => submit()}>{tab ? 'Save' : 'Add tab'}</Button>
      </>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="tab-name"
          hint={taken ? <span className="text-rose-600 dark:text-rose-400">There's already a tab called “{name.trim()}”.</span> : undefined}>
          <Input id="tab-name" autoFocus value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="Innovative Projects" />
        </Field>
        <Field label="Icon">
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(TAB_ICONS).map(([id, Icon]) => (
              <button key={id} type="button" onClick={() => setIcon(id)} aria-label={id} aria-pressed={icon === id}
                className={cn('flex size-9 items-center justify-center rounded-lg border transition-colors',
                  icon === id ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:border-line-strong hover:text-fg')}>
                <Icon className="size-4" />
              </button>
            ))}
          </div>
        </Field>
      </form>
    </Dialog>
  )
}
