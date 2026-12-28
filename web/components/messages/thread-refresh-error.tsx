'use client'

import { ListContinuation } from '@/components/shared/list-continuation'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ThreadRefreshError({
  message,
  refreshing,
  retry,
}: {
  message: string | null
  refreshing: boolean
  retry: () => Promise<void>
}) {
  const t = useTranslations()
  return (
    <ListContinuation isShown={message !== null}>
      <Alert variant='destructive'>
        <AlertDescription>{message}</AlertDescription>
        <Button
          type='button'
          variant='outline'
          size='touchSm'
          disabled={refreshing}
          onClick={() => {
            void retry()
          }}
        >
          {t('extracted.shared.paginatedListFooter.retry_942087cc')}
        </Button>
      </Alert>
    </ListContinuation>
  )
}
