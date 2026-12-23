'use client'

import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { recordCopyrightTerritorialAcknowledgmentFailure } from '@/lib/api/client/copyright-territorial-decisions'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { copyrightTerritorialOutcomeLabel } from './copyright-staff-labels'
import { CopyrightStaffTerritorialDecision } from './copyright-staff-territorial-decision'
import { CopyrightStaffTerritorialCollections } from './copyright-staff-territorial-collections'
import type { SubmitReview } from './copyright-staff-review-buttons'
import { ExternalLink } from '@/components/ui/external-link'
export function CopyrightStaffTerritorial({
  item,
  pending,
  onReview,
}: {
  item: CopyrightStaffQueueItem
  pending: boolean
  onReview: SubmitReview
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const territorial = item.territorial
  const [showDetails, setShowDetails] = useState(false)
  if (!territorial || item.jurisdiction === 'us_dmca') return null
  const jurisdiction = item.jurisdiction
  const acknowledgmentTerminal =
    territorial.acknowledgment.acknowledged_at !== null ||
    territorial.acknowledgment.exhausted_at !== null
  return (
    <fieldset
      aria-label='Territorial notice review'
      className='min-w-0 space-y-4 rounded border p-4'
      data-pw='copyright-staff-territorial'
    >
      <h3 className='text-lg font-semibold'>EU/UK notice details</h3>
      <dl className='grid gap-2 text-sm'>
        <div>
          <dt className='font-medium'>Notifier</dt>
          <dd>{territorial.notifier.name ?? item.claimant.display_name ?? 'Name not recorded'}</dd>
        </div>
        <div>
          <dt className='font-medium'>Notifier email</dt>
          <dd className='[overflow-wrap:anywhere]'>
            {territorial.notifier.email ?? 'Email not recorded'}
          </dd>
        </div>
        <div>
          <dt className='font-medium'>Contact</dt>
          <dd className='[overflow-wrap:anywhere]'>{item.claimant.contact}</dd>
        </div>
        <div>
          <dt className='font-medium'>Content description</dt>
          <dd className='[overflow-wrap:anywhere]'>{item.work_description}</dd>
        </div>
        <div>
          <dt className='font-medium'>Hosted use</dt>
          <dd>
            <ExternalLink
              className='break-all underline'
              data-pw='copyright-staff-territorial-hosted-use-url'
              href={territorial.hosted_use_url}
              rel='noreferrer'
            >
              {territorial.hosted_use_url}
            </ExternalLink>
          </dd>
        </div>
        <div>
          <dt className='font-medium'>Grounds</dt>
          <dd className='whitespace-pre-wrap [overflow-wrap:anywhere]'>{territorial.grounds}</dd>
        </div>
      </dl>

      <fieldset
        aria-label='Acknowledgment status'
        className='min-w-0 space-y-2'
      >
        <h4 className='font-medium'>Acknowledgment</h4>
        <p className='text-sm'>
          Attempts: {territorial.acknowledgment.attempt_count}. Last attempt:{' '}
          {formatDate(territorial.acknowledgment.last_attempt_at, uiLocale)}. Acknowledged:{' '}
          {formatDate(territorial.acknowledgment.acknowledged_at, uiLocale)}.
        </p>
        {territorial.acknowledgment.exhausted_at ? (
          <p className='text-sm text-muted-foreground'>
            Acknowledgment attempts are exhausted. Escalated:{' '}
            {territorial.acknowledgment.escalated ? 'yes' : 'no'}.
          </p>
        ) : null}
        {!acknowledgmentTerminal ? (
          <ButtonGroup>
            <Button
              data-pw='copyright-staff-territorial-record-failure'
              disabled={pending}
              onClick={() =>
                onReview(
                  () => recordCopyrightTerritorialAcknowledgmentFailure(jurisdiction, item.id),
                  'Failed acknowledgment recorded.',
                )
              }
              size='touchSm'
              type='button'
            >
              Record failed acknowledgment
            </Button>
          </ButtonGroup>
        ) : null}
      </fieldset>

      {territorial.decision ? (
        <fieldset
          aria-label='Current decision'
          className='min-w-0 space-y-2'
        >
          <h4 className='font-medium'>
            {t('copyright.staff.territorial.currentDecision', {
              outcome: copyrightTerritorialOutcomeLabel(territorial.decision.outcome, t),
            })}
          </h4>
          <p className='text-sm'>Decided {formatDate(territorial.decision.decided_at, uiLocale)}</p>
          <p className='whitespace-pre-wrap text-sm [overflow-wrap:anywhere]'>
            Internal rationale: {territorial.decision.rationale}
          </p>
          <p className='whitespace-pre-wrap text-sm [overflow-wrap:anywhere]'>
            Public explanation: {territorial.decision.public_explanation}
          </p>
        </fieldset>
      ) : null}
      {territorial.reopened_at ? (
        <p className='text-sm'>
          Complaint upheld. Reopened {formatDate(territorial.reopened_at, uiLocale)}.
        </p>
      ) : null}

      <CopyrightStaffTerritorialDecision
        item={item}
        onReview={onReview}
        pending={pending}
      />
      <fieldset
        aria-label='Case details'
        className='min-w-0 space-y-3'
      >
        <p className='text-sm'>
          {territorial.complaint_count} complaint{territorial.complaint_count === 1 ? '' : 's'}
          {item.jurisdiction === 'eu_dsa'
            ? `, ${territorial.dispute_settlement_count} dispute settlement${territorial.dispute_settlement_count === 1 ? '' : 's'}`
            : ''}
          .
        </p>
        <Button
          className='h-auto min-h-11 py-2 text-left whitespace-normal sm:min-h-7 sm:py-1'
          data-pw='copyright-staff-territorial-open-details'
          onClick={() => setShowDetails(true)}
          size='touchSm'
          type='button'
        >
          View deliveries, complaints and settlements
        </Button>
        {showDetails ? (
          <CopyrightStaffTerritorialCollections
            item={item}
            onClose={() => setShowDetails(false)}
            onReview={onReview}
            pending={pending}
          />
        ) : null}
      </fieldset>
    </fieldset>
  )
}

function formatDate(value: string | null, uiLocale: string): string {
  return value ? formatUtcDateTime(value, uiLocale) : 'Not recorded'
}
