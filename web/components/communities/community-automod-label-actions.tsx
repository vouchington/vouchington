'use client'

import { CheckCircle2, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { PendingAutomodReviewAction } from './community-automod-review-helpers'

/** A held or approved post takes a label only; a moderator changes its state elsewhere. */
export function CommunityAutomodLabelActions({
  state,
  disabled,
  onSubmit,
}: {
  state: 'held' | 'approved'
  disabled: boolean
  onSubmit: (pendingAction: PendingAutomodReviewAction) => void
}) {
  const t = useTranslations()
  const held = state === 'held'
  return (
    <>
      <p className='text-sm text-muted-foreground'>
        {held
          ? t('extracted.communities.communityAutomodReviewAction.approveOrRejectItInThe_5f8c1d63')
          : t(
              'extracted.communities.communityAutomodReviewAction.removeItFromThePostPage_90e2b7d4',
            )}
      </p>
      {held ? (
        <>
          <Button
            type='button'
            className='w-full justify-start'
            disabled={disabled}
            onClick={() => onSubmit('wrong_hold')}
            data-pw='automod-wrong-hold-button'
          >
            <RotateCcw className='size-4' />
            {t('extracted.communities.communityAutomodReviewAction.wrongHold_b4a2e817')}
          </Button>
          <Button
            type='button'
            variant='outline'
            className='w-full justify-start'
            disabled={disabled}
            onClick={() => onSubmit('correct_hold')}
            data-pw='automod-correct-hold-button'
          >
            <CheckCircle2 className='size-4' />
            {t('extracted.communities.communityAutomodReviewAction.correctHold_d17f4a09')}
          </Button>
        </>
      ) : (
        <>
          <Button
            type='button'
            className='w-full justify-start'
            disabled={disabled}
            onClick={() => onSubmit('wrong_approval')}
            data-pw='automod-wrong-approval-button'
          >
            <RotateCcw className='size-4' />
            {t('extracted.communities.communityAutomodReviewAction.wrongApproval_7b34e1a8')}
          </Button>
          <Button
            type='button'
            variant='outline'
            className='w-full justify-start'
            disabled={disabled}
            onClick={() => onSubmit('correct_approval')}
            data-pw='automod-correct-approval-button'
          >
            <CheckCircle2 className='size-4' />
            {t('extracted.communities.communityAutomodReviewAction.correctApproval_e5a90c26')}
          </Button>
        </>
      )}
    </>
  )
}
