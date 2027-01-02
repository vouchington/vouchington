'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { decideCopyrightTerritorialRedress } from '@/lib/api/client/copyright-territorial-redress'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import type { CopyrightTerritorialComplaint } from '@/types/copyright-territorial'
import {
  copyrightTerritorialDispositionLabel,
  copyrightTerritorialPartyRoleLabel,
} from './copyright-staff-labels'
import type { SubmitReview } from './copyright-staff-review-buttons'

export function CopyrightStaffTerritorialComplaintReview({
  complaint,
  item,
  onReview,
  pending,
}: {
  complaint: CopyrightTerritorialComplaint
  item: CopyrightStaffQueueItem
  onReview: SubmitReview
  pending: boolean
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const [disposition, setDisposition] = useState<'maintain' | 'revoke'>('maintain')
  const [rationale, setRationale] = useState('')
  const trimmedRationale = rationale.trim()
  const jurisdiction = item.jurisdiction
  if (jurisdiction === 'us_dmca') return null
  return (
    <article className='space-y-3 rounded border p-4'>
      <div className='space-y-1'>
        <h4 className='font-medium'>
          Complaint from {copyrightTerritorialPartyRoleLabel(complaint.filed_by, t)}
        </h4>
        <p className='whitespace-pre-wrap text-sm'>{complaint.explanation}</p>
        <p className='text-sm text-muted-foreground'>
          Informed: {formatDate(complaint.informed_at, uiLocale)} · Complaint deadline:{' '}
          {formatDate(complaint.window_ends_at, uiLocale)}
        </p>
      </div>
      {complaint.decision ? (
        <div className='space-y-1 text-sm'>
          <p>
            Decision:{' '}
            {copyrightTerritorialDispositionLabel(complaint.decision.staff_disposition, t)}
          </p>
          <p>Decision recorded {formatDate(complaint.decision.decided_at, uiLocale)}</p>
          <p className='whitespace-pre-wrap'>Rationale: {complaint.decision.rationale}</p>
        </div>
      ) : (
        <div className='space-y-3'>
          <fieldset
            disabled={pending}
            className='min-w-0 space-y-3'
          >
            <fieldset className='space-y-2'>
              <legend className='text-sm font-medium'>Complaint decision</legend>
              <RadioGroup
                aria-label={`Decision for complaint received ${formatDate(complaint.received_at, uiLocale)}`}
                disabled={pending}
                onValueChange={value => setDisposition(value as 'maintain' | 'revoke')}
                value={disposition}
              >
                <div className='flex items-center gap-2'>
                  <RadioGroupItem
                    id={`maintain-${complaint.id}`}
                    value='maintain'
                  />
                  <Label htmlFor={`maintain-${complaint.id}`}>Maintain</Label>
                </div>
                <div className='flex items-center gap-2'>
                  <RadioGroupItem
                    id={`revoke-${complaint.id}`}
                    value='revoke'
                  />
                  <Label htmlFor={`revoke-${complaint.id}`}>Revoke</Label>
                </div>
              </RadioGroup>
            </fieldset>
            <p className='text-sm text-muted-foreground'>
              Revoke restores restricted material and voids its repeat-infringer incident. Revoke on
              a no-action decision returns the notice to staff for a new decision.
            </p>
            <div className='space-y-2'>
              <Label htmlFor={`complaint-rationale-${complaint.id}`}>
                Rationale for the complainant
              </Label>
              <p className='text-sm text-muted-foreground'>
                This rationale is written for the complainant.
              </p>
              <Textarea
                id={`complaint-rationale-${complaint.id}`}
                onChange={event => setRationale(event.target.value)}
                value={rationale}
              />
            </div>
          </fieldset>
          <UnsavedChangesGuard dirty={rationale !== ''} />
          <ButtonGroup>
            <Button
              data-pw='copyright-staff-territorial-complaint-review-submit'
              disabled={pending || trimmedRationale.length === 0}
              onClick={() =>
                onReview(
                  () =>
                    decideCopyrightTerritorialRedress(jurisdiction, item.id, complaint.id, {
                      staff_disposition: disposition,
                      rationale: trimmedRationale,
                    }),
                  `${disposition === 'maintain' ? 'Maintain' : 'Revoke'} decision recorded.`,
                )
              }
              size='touchSm'
            >
              Record {disposition === 'maintain' ? 'Maintain' : 'Revoke'} decision
            </Button>
          </ButtonGroup>
        </div>
      )}
    </article>
  )
}

function formatDate(value: string | null, uiLocale: string): string {
  return value ? formatUtcDateTime(value, uiLocale) : 'Not recorded'
}
