'use client'

import { useRef } from 'react'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { useRouter } from 'next/navigation'
import { ClaimTopicForm } from './claim-topic-form'
import { DomainVerificationPanel } from './domain-verification-panel'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { TOPIC_CLAIM_STATE_LABEL_KEYS } from '@/lib/i18n/code-labels/topic-claim-state'
import { getTopicClaimState, type TopicClaim } from '@/types/topic-claims'

interface TopicClaimFlowProps {
  topicIdOrSlug: string
  existingClaim?: TopicClaim
}

export function TopicClaimFlow({ topicIdOrSlug, existingClaim }: TopicClaimFlowProps) {
  const router = useRouter()
  const submitted = useRef(false)
  const createdClaimId = useRef<string | null>(null)

  const t = useTranslations()
  const locale = useUiLocale()
  const form = (
    <ClaimTopicForm
      topicIdOrSlug={topicIdOrSlug}
      onSuccess={claimId => {
        createdClaimId.current = claimId
        router.refresh()
      }}
    />
  )
  if (!existingClaim) return form
  const state = getTopicClaimState(existingClaim)
  if (state !== 'pending') {
    const reason =
      state === 'revoked' ? existingClaim.revocation_reason : existingClaim.rejection_reason
    return (
      <>
        <div
          ref={node => {
            if (submitted.current) focusIfLost(node)
          }}
          tabIndex={-1}
          aria-live='polite'
          className='space-y-2'
        >
          <h2 className='font-semibold'>{t(TOPIC_CLAIM_STATE_LABEL_KEYS[state])}</h2>
          {reason && (
            <p
              lang=''
              dir='auto'
              className='whitespace-pre-wrap wrap-anywhere'
            >
              {reason}
            </p>
          )}
        </div>
        {state !== 'verified' && form}
      </>
    )
  }
  const panel = (
    <DomainVerificationPanel
      key={existingClaim.id}
      ref={node => {
        if (!node || createdClaimId.current !== existingClaim.id) return
        createdClaimId.current = null
        focusIfLost(node)
      }}
      topicIdOrSlug={topicIdOrSlug}
      claim={existingClaim}
      onVerified={() => {
        submitted.current = true
        router.refresh()
      }}
      hasHostname={Boolean(existingClaim.verification_hostname_id)}
    />
  )
  return (
    <>
      {existingClaim.submitted_at && (
        <div
          ref={node => {
            if (submitted.current) focusIfLost(node)
          }}
          tabIndex={-1}
          aria-live='polite'
          className='space-y-2'
        >
          <h2 className='font-semibold'>
            {t('extracted.appeals.memberAppealRow.pendingReview_f1c45f3f')}
          </h2>
          <time dateTime={existingClaim.submitted_at}>
            {new Date(existingClaim.submitted_at).toLocaleDateString(locale, {
              dateStyle: 'medium',
              timeZone: 'UTC',
            })}
          </time>
          <p
            lang=''
            dir='auto'
            className='whitespace-pre-wrap wrap-anywhere'
          >
            {existingClaim.evidence}
          </p>
        </div>
      )}
      {(!existingClaim.submitted_at || existingClaim.verification_hostname_id) && panel}
    </>
  )
}
