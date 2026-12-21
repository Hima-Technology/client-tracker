import { STAGE } from '@/lib/constants'
import type { Client, Status } from '@/lib/types'
import { useData } from '@/hooks/useData'
import { cn } from '@/lib/utils'

/** A pipeline column badge in the column's own colour. */
export function StageChip({ name, color, kind, className }: { name: string; color: string; kind: Status; className?: string }) {
  const Icon = STAGE[kind].icon
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset', className)}
      style={{ background: `${color}1a`, color, ['--tw-ring-color' as string]: `${color}40` }}>
      <Icon className="size-3" strokeWidth={2.25} />
      {name}
    </span>
  )
}

/** The column a client is in right now. */
export function ClientStageBadge({ client, className }: { client: Pick<Client, 'stage_id' | 'status'>; className?: string }) {
  const { stageOf } = useData()
  const s = stageOf(client)
  const def = STAGE[client.status]
  return <StageChip name={s?.name ?? def.label} color={s?.color ?? def.hex} kind={s?.kind ?? client.status} className={className} />
}
