'use client'

import { RefreshCw } from 'lucide-react'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { LinkTab, LinkTabs } from '@/components/shared/link-tabs'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { IntegrityPenaltyStatus } from './use-integrity-penalties'

interface IntegrityPenaltiesHeaderProps {
  flagsPath: string
  isPending: boolean
  onRefresh: () => void
  onStatusChange: (status: IntegrityPenaltyStatus) => void
  penaltiesPath: string
  selectedStatus: IntegrityPenaltyStatus
}

export function IntegrityPenaltiesHeader(props: IntegrityPenaltiesHeaderProps) {
  const t = useTranslations()
  return (
    <AdminPageHeader
      dataPw='report-integrity-penalties-heading'
      title={t('extracted.flags.integrityPenalties.reportTitle_6f7f2d01')}
      description={t('extracted.flags.integrityPenalties.description_7c9e11ab')}
    >
      <LinkTabs
        label={t('extracted.intents.admin.reportIntegrity_7d7661b2')}
        className='w-auto max-w-full'
      >
        <LinkTab
          href={props.flagsPath}
          active={false}
          data-pw='report-integrity-flags-tab'
        >
          {t('extracted.flags.integrityPenalties.flags_81a36f40')}
        </LinkTab>
        <LinkTab
          href={props.penaltiesPath}
          active
          data-pw='integrity-penalties-header-penalties'
        >
          {t('extracted.flags.integrityPenalties.penalties_f9ca26c7')}
        </LinkTab>
      </LinkTabs>
      <Select
        value={props.selectedStatus}
        onValueChange={value => props.onStatusChange(value as IntegrityPenaltyStatus)}
      >
        <SelectTrigger
          className={`w-36 ${FILTER_CONTROL_HEIGHT}`}
          aria-label={t('extracted.flags.integrityPenalties.filterByStatus_bbe02316')}
          data-pw='report-integrity-penalties-status-filter'
          disabled={props.isPending}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='active'>
            {t('extracted.flags.integrityPenalties.active_8bb00d32')}
          </SelectItem>
          <SelectItem value='revoked'>
            {t('extracted.flags.integrityPenalties.revoked_3321829a')}
          </SelectItem>
          <SelectItem value='all'>
            {t('extracted.flags.integrityPenalties.all_a52ace42')}
          </SelectItem>
        </SelectContent>
      </Select>
      <Button
        data-pw='integrity-penalties-header-refresh'
        variant='outline'
        className={`w-11 px-0 sm:w-9 ${FILTER_CONTROL_HEIGHT}`}
        onClick={props.onRefresh}
        aria-label={t('extracted.flags.integrityPenalties.refresh_c8466d9d')}
        disabled={props.isPending}
      >
        <RefreshCw className={`h-4 w-4 ${props.isPending ? 'animate-spin' : ''}`} />
      </Button>
    </AdminPageHeader>
  )
}
