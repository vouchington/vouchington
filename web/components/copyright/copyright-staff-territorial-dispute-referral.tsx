'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { referCopyrightEuDisputeSettlement } from '@/lib/api/client/copyright-territorial-redress'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import type {
  CopyrightTerritorialClaimant,
  CopyrightTerritorialPoster,
} from '@/types/copyright-territorial'
import type { SubmitReview } from './copyright-staff-review-buttons'
import { dateForInput } from './copyright-staff-territorial-dispute-date'

type PosterOption = { id: string; label: string }

/** A poster on several targets has a row per target but is one option. */
function getPosterOptions(posters: readonly CopyrightTerritorialPoster[]): PosterOption[] {
  const labels = new Map<string, string>()
  for (const poster of posters) {
    if (poster.user_id && !labels.has(poster.user_id)) {
      labels.set(poster.user_id, `Poster ${labels.size + 1}`)
    }
  }
  return [...labels].map(([id, label]) => ({ id, label }))
}

export function CopyrightStaffTerritorialReferralFields({
  item,
  posters,
  claimants,
  onReview,
  pending,
}: {
  item: CopyrightStaffQueueItem
  posters: readonly CopyrightTerritorialPoster[]
  claimants: readonly CopyrightTerritorialClaimant[]
  onReview: SubmitReview
  pending: boolean
}) {
  const posterOptions = getPosterOptions(posters)
  const notifierId = claimants[0]?.user_id
  const [bodyName, setBodyName] = useState('')
  const [referredAt, setReferredAt] = useState(() => dateForInput())
  const [party, setParty] = useState<'' | 'poster' | 'notifier'>('')
  const [posterId, setPosterId] = useState(posterOptions[0]?.id ?? '')
  const referredByUserId = party === 'notifier' ? notifierId : party === 'poster' ? posterId : null
  const canSubmit =
    bodyName.trim().length > 0 &&
    referredAt.length > 0 &&
    party !== '' &&
    (party === 'notifier' || !!referredByUserId)
  return (
    <form
      className='space-y-3 rounded border p-3'
      onSubmit={event => {
        event.preventDefault()
        if (!canSubmit) return
        onReview(
          () =>
            referCopyrightEuDisputeSettlement(item.id, {
              body_name: bodyName.trim(),
              referred_at: new Date(referredAt).toISOString(),
              referred_by_party: party,
              ...(referredByUserId ? { referred_by_id: referredByUserId } : {}),
            }),
          'Dispute settlement referral recorded.',
        )
      }}
    >
      <h4 className='font-medium'>Record a referral</h4>
      <fieldset
        disabled={pending}
        className='min-w-0 space-y-3'
      >
        <div className='space-y-1'>
          <Label htmlFor={`dispute-body-${item.id}`}>Dispute settlement body</Label>
          <Input
            id={`dispute-body-${item.id}`}
            maxLength={200}
            onChange={event => setBodyName(event.target.value)}
            value={bodyName}
          />
        </div>
        <div className='space-y-1'>
          <Label htmlFor={`dispute-referred-at-${item.id}`}>Referral date</Label>
          <Input
            id={`dispute-referred-at-${item.id}`}
            onChange={event => setReferredAt(event.target.value)}
            type='datetime-local'
            value={referredAt}
          />
        </div>
        <div className='space-y-1'>
          <Label
            htmlFor={`dispute-party-${item.id}`}
            id={`dispute-party-${item.id}-label`}
          >
            Party that referred the dispute
          </Label>
          <Select
            onValueChange={value => setParty(value as 'poster' | 'notifier')}
            value={party}
          >
            <SelectTrigger id={`dispute-party-${item.id}`}>
              <SelectValue placeholder='Choose a party' />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='notifier'>Notifier</SelectItem>
              {posterOptions.length > 0 && <SelectItem value='poster'>Poster</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        {party === 'poster' && posterOptions.length > 1 && (
          <div className='space-y-1'>
            <Label
              htmlFor={`dispute-poster-${item.id}`}
              id={`dispute-poster-${item.id}-label`}
            >
              Poster
            </Label>
            <Select
              onValueChange={setPosterId}
              value={posterId}
            >
              <SelectTrigger id={`dispute-poster-${item.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {posterOptions.map(poster => (
                  <SelectItem
                    key={poster.id}
                    value={poster.id}
                  >
                    {poster.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </fieldset>
      <ButtonGroup>
        <Button
          data-pw='copyright-staff-territorial-dispute-referral-submit'
          disabled={pending || !canSubmit}
          size='touchSm'
          type='submit'
        >
          Record referral
        </Button>
      </ButtonGroup>
    </form>
  )
}
