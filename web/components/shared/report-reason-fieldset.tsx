'use client'

import { codeLabel } from '@/lib/i18n/code-label'
import Link from 'next/link'
import { ExternalLinkIcon } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  MODERATION_REPORT_REASON_OPTIONS,
  type ReportableEntityType,
  type ReportReason,
} from '@/lib/api/client/reports'
import { useTranslations } from '@/lib/i18n/use-translations'
import { REPORT_REASON_LABEL_KEYS } from '@/lib/i18n/code-labels/report-reason'

interface Props {
  disabled?: boolean
  entityType: ReportableEntityType
  reason: ReportReason | null
  canFlagForProof?: boolean
  canReportOrdinary?: boolean
  onSelect: (reason: ReportReason) => void
}

// Kebab-case test-id suffix per reason; combined with the `report-reason-` prefix below into the
// data-pw consumed by playwright/tests/reporting specs. The Record type guards exhaustiveness, and
// keeping the suffix as data avoids a function call inside data-pw (web-data-pw-simple).
const REPORT_REASON_PW_SUFFIX: Record<ReportReason, string> = {
  spam: 'spam',
  harassment: 'harassment',
  misinformation: 'misinformation',
  illegal_content: 'illegal-content',
  vote_manipulation: 'vote-manipulation',
  proof: 'proof',
  other: 'other',
}

export function ReportReasonFieldset({
  disabled,
  entityType,
  reason,
  onSelect,
  canFlagForProof = false,
  canReportOrdinary = true,
}: Props) {
  const t = useTranslations()
  return (
    <div className='space-y-2'>
      <p className='text-sm font-medium'>
        {t('extracted.shared.reportReasonFieldset.reason_f81ab834')}
      </p>
      <RadioGroup
        disabled={disabled}
        aria-label={t('extracted.shared.reportReasonFieldset.reason_f81ab834')}
        value={reason ?? ''}
        onValueChange={(value: string) => onSelect(value as ReportReason)}
        className='gap-1'
      >
        {getVisibleReportReasonOptions(entityType, canFlagForProof, canReportOrdinary).map(
          option => {
            const id = `report-reason-input-${option.value}`
            return (
              <Label
                key={option.value}
                htmlFor={id}
                className='flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm font-normal hover:bg-accent'
              >
                <RadioGroupItem
                  id={id}
                  value={option.value}
                  // oxlint-disable-next-line no-mistakes/playwright-literals -- single-interpolation kebab id; consumed by playwright/tests/reporting specs
                  data-pw={`report-reason-${REPORT_REASON_PW_SUFFIX[option.value]}`}
                />
                {codeLabel(REPORT_REASON_LABEL_KEYS, option.value, t)}
              </Label>
            )
          },
        )}
      </RadioGroup>
      {/* Copyright is not a report reason: infringement goes through the notice form. */}
      <div className='px-2 text-sm'>
        <Link
          href='/copyright/notices/new'
          className='inline-flex min-h-11 items-center gap-1 underline sm:min-h-0'
          data-pw='report-reason-copyright'
          prefetch={false}
        >
          {t('extracted.shared.reportReasonFieldset.copyright_8dfc77ab')}
          <ExternalLinkIcon className='size-3' />
        </Link>
        <p className='text-xs text-muted-foreground'>
          {t(
            'extracted.shared.reportReasonFieldset.copyrightInfringementNeedsACopyrightNotice_65b1ce8a',
          )}
        </p>
      </div>
    </div>
  )
}

function getVisibleReportReasonOptions(
  entityType: ReportableEntityType,
  canFlagForProof: boolean,
  canReportOrdinary: boolean,
) {
  return MODERATION_REPORT_REASON_OPTIONS.filter(option => {
    if (option.value === 'proof') return entityType === 'post' && canFlagForProof
    return canReportOrdinary && (option.value !== 'vote_manipulation' || entityType === 'post')
  })
}
