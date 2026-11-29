import { CloudUpload } from 'lucide-react'
import { useOutboxCommands } from '@/core/outbox'

export function PendingSyncPill() {
  const { pendingCount } = useOutboxCommands()

  if (pendingCount === 0) return null

  return (
    <span
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="pending-sync-pill"
      className="inline-flex min-h-8 items-center gap-2 whitespace-nowrap rounded-full border border-border/80 bg-background/95 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur-sm"
    >
      <CloudUpload className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      {pendingCount} {pendingCount === 1 ? 'change' : 'changes'} pending
    </span>
  )
}
