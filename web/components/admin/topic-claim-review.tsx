'use client'

import { ApiError } from '@vouchington/api-client'
import { codeLabel } from '@/lib/i18n/code-label'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TimeAgo } from '@/components/shared/time-ago'
import onError from '@/lib/on-error/on-error'
import {
  adminVerifyTopicClaim,
  adminRejectTopicClaim,
  adminRevokeTopicClaim,
} from '@/lib/api/client/topic-claims'
import { getTopicClaimState, type TopicClaim } from '@/types/topic-claims'
import { TOPIC_CLAIM_STATE_LABEL_KEYS } from '@/lib/i18n/code-labels/topic-claim-state'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getUserLabel } from '@/lib/users/user-helpers'
import { TopicClaimEvidence } from './topic-claim-evidence'

interface TopicClaimReviewProps {
  onDecision?: (id: string) => void
  claim: TopicClaim
}

export function TopicClaimReview({ claim, onDecision }: TopicClaimReviewProps) {
  const t = useTranslations()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [rejectionReason, setRejectionReason] = useState('')
  const [revocationReason, setRevocationReason] = useState('')
  const [loading, setLoading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const state = getTopicClaimState(claim)
  const [unavailable, setUnavailable] = useState(false)
  const busy = loading !== null || isPending || unavailable

  function handleFailure(err: unknown, fallback: string) {
    if (err instanceof ApiError && err.status === 404) {
      // The row can disappear on refresh, so keep the explanation outside it.
      onError(err, { fallback })
      setUnavailable(true)
      onDecision?.(claim.id)
      startTransition(() => router.refresh())
      return
    }
    setError(onError(err, { display: 'inline', fallback }))
  }

  async function handleVerify() {
    setLoading('verify')
    setError(null)
    try {
      await adminVerifyTopicClaim(claim.id)
      onDecision?.(claim.id)
      startTransition(() => router.refresh())
    } catch (err) {
      handleFailure(err, t('extracted.admin.topicClaimReview.failedToVerifyClaim_97a65960'))
    } finally {
      setLoading(null)
    }
  }

  async function handleReject() {
    if (!rejectionReason.trim()) return
    setLoading('reject')
    setError(null)
    try {
      await adminRejectTopicClaim(claim.id, rejectionReason)
      onDecision?.(claim.id)
      startTransition(() => router.refresh())
    } catch (err) {
      handleFailure(err, t('extracted.admin.topicClaimReview.failedToRejectClaim_93d4aec4'))
    } finally {
      setLoading(null)
    }
  }

  async function handleRevoke() {
    if (!revocationReason.trim()) return
    setLoading('revoke')
    setError(null)
    try {
      await adminRevokeTopicClaim(claim.id, revocationReason)
      onDecision?.(claim.id)
      startTransition(() => router.refresh())
    } catch (err) {
      handleFailure(err, t('extracted.admin.topicClaimReview.failedToRevokeClaim_776b0940'))
    } finally {
      setLoading(null)
    }
  }

  return (
    <div
      className='space-y-3 rounded-md border p-4'
      data-focus-row={claim.id}
      data-focus-return
      tabIndex={-1}
      data-pw='topic-claim-review'
    >
      <div className='flex items-start justify-between'>
        <div>
          <p className='text-sm font-medium'>
            {claim.topic_name === 'topic'
              ? t('extracted.landingPagesManager.itemPickerFields.topic_7e61847d')
              : claim.topic_name}
          </p>
          <p className='text-xs text-muted-foreground'>
            {getUserLabel(
              {
                id: claim.claimant_user_id,
                username: claim.claimant_username,
                display_account: { name: claim.claimant_display_name },
                is_deleted: claim.claimant_is_deleted ?? undefined,
              },
              t,
            )}{' '}
            <span className='inline-block w-28 max-w-full truncate align-bottom'>
              <TimeAgo date={claim.created_at} />
            </span>
          </p>
          <p className='mt-1 text-xs'>
            {t('extracted.admin.topicClaimReview.roleRole_4c7be8b1', { role: claim.claimed_role })}
          </p>
        </div>
        <span className='inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-border'>
          {codeLabel(TOPIC_CLAIM_STATE_LABEL_KEYS, state, t)}
        </span>
      </div>
      {claim.evidence ? <TopicClaimEvidence evidence={claim.evidence} /> : null}
      {error ? (
        <p
          role='alert'
          className='text-sm text-destructive'
        >
          {error}
        </p>
      ) : null}
      {state === 'pending' ? (
        <div className='space-y-2'>
          <div className='flex gap-2'>
            <Button
              size='sm'
              onClick={handleVerify}
              loading={loading === 'verify'}
              disabled={busy}
              data-pw='claim-approve'
            >
              {loading === 'verify'
                ? t('extracted.admin.topicClaimReview.verifying_2ec1ac7d')
                : t('extracted.admin.topicClaimReview.verifyApprove_94afa28e')}
            </Button>
          </div>
          <div className='flex gap-2'>
            <Input
              disabled={busy}
              value={rejectionReason}
              onChange={e => setRejectionReason(e.target.value)}
              placeholder={t('extracted.admin.topicClaimReview.rejectionReasonRequired_7891700f')}
            />
            <Button
              size='sm'
              variant='outline'
              onClick={handleReject}
              loading={loading === 'reject'}
              disabled={busy || !rejectionReason.trim()}
              data-pw='claim-reject'
            >
              {t('extracted.admin.topicClaimReview.reject_ab604a36')}
            </Button>
          </div>
        </div>
      ) : state === 'verified' ? (
        <div className='flex gap-2'>
          <Input
            disabled={busy}
            value={revocationReason}
            onChange={e => setRevocationReason(e.target.value)}
            placeholder={t('extracted.admin.topicClaimReview.revocationReasonRequired_c8ffed1e')}
          />
          <Button
            size='sm'
            variant='destructive'
            onClick={handleRevoke}
            loading={loading === 'revoke'}
            disabled={busy || !revocationReason.trim()}
            data-pw='claim-revoke'
          >
            {t('extracted.admin.topicClaimReview.revoke_87e6d00b')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
