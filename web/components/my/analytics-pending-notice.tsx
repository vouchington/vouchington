'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { Button } from '@/components/ui/button'

export function AnalyticsPendingNotice() {
  const router = useRouter()
  const [refreshing, startTransition] = useTransition()

  return (
    <div className='flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground'>
      <output>Computing your analytics. Refresh to check for results.</output>
      <Button
        type='button'
        variant='outline'
        disabled={refreshing}
        onClick={() => startTransition(() => router.refresh())}
      >
        Refresh
      </Button>
    </div>
  )
}
