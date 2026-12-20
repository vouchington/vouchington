'use client'

import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/lib/i18n/use-translations'

export default function ScheduledJobsLoadingState() {
  const t = useTranslations()
  return (
    <div className='flex min-h-screen items-center justify-center'>
      <h1 className='sr-only'>{t('extracted.queues.scheduledJobsLoadState.queues_be77db11')}</h1>
      <div className='flex flex-col items-center gap-4'>
        <Spinner
          className='size-8 text-primary'
          aria-hidden
        />
        <p className='text-muted-foreground'>
          {t('extracted.queues.scheduledJobsLoadState.loadingScheduledJobs_22dbad5e')}
        </p>
      </div>
    </div>
  )
}
