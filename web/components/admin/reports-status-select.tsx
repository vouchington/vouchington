'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from '@/lib/i18n/use-translations'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { cn } from '@/lib/utils'

type ReportsStatusSelectProps = {
  statusFilter?: string
}

export function ReportsStatusSelect({ statusFilter }: ReportsStatusSelectProps) {
  const t = useTranslations()
  const router = useRouter()

  return (
    <Select
      value={statusFilter ?? 'all'}
      onValueChange={value => {
        const params = new URL(window.location.href).searchParams
        if (value === 'all') params.delete('status')
        else params.set('status', value)
        params.delete('after')
        params.delete('before')
        const query = params.toString()
        router.push(query ? `/my/reports?${query}` : '/my/reports', { scroll: false })
      }}
    >
      <SelectTrigger
        aria-label={t('extracted.admin.reportsClient.filterReportsByStatus')}
        className={cn('w-auto min-w-fit flex-1 sm:w-44 sm:flex-none', FILTER_CONTROL_HEIGHT)}
        data-pw='reports-status-trigger'
      >
        <SelectValue placeholder={t('extracted.admin.reportsClient.filterReportsByStatus')} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value='all'>{t('extracted.admin.reportsClient.statusAll')}</SelectItem>
        <SelectItem value='pending'>{t('extracted.admin.reportsClient.statusPending')}</SelectItem>
        <SelectItem value='reviewed'>
          {t('extracted.admin.reportsClient.statusReviewed')}
        </SelectItem>
        <SelectItem value='actioned'>
          {t('extracted.admin.reportsClient.statusActioned')}
        </SelectItem>
        <SelectItem value='dismissed'>
          {t('extracted.admin.reportsClient.statusDismissed')}
        </SelectItem>
      </SelectContent>
    </Select>
  )
}
