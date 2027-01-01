'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useGuardedDismissal } from '@vouchington/react-unsaved-changes'
import { useEffect, useEffectEvent, useReducer, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import onError from '@/lib/on-error/on-error'
import { createReviewDispute } from '@/lib/api/client/disputes'
import { DisputeForm } from './dispute-form'
import { useTranslations } from '@/lib/i18n/use-translations'

interface State {
  reason: string
  claimText: string
  loading: boolean
  error: string | null
  submitted: boolean
}

type Action =
  | { type: 'set_reason'; value: string }
  | { type: 'set_claim_text'; value: string }
  | { type: 'set_loading'; value: boolean }
  | { type: 'set_error'; value: string | null }
  | { type: 'set_submitted' }
  | { type: 'reset' }

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'set_reason': {
      return { ...state, reason: action.value }
    }
    case 'set_claim_text': {
      return { ...state, claimText: action.value }
    }
    case 'set_loading': {
      return { ...state, loading: action.value }
    }
    case 'set_error': {
      return { ...state, error: action.value }
    }
    case 'set_submitted': {
      return { ...state, submitted: true }
    }
    case 'reset': {
      return { reason: '', claimText: '', loading: false, error: null, submitted: false }
    }
  }
}

interface DisputeReviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  postId: string
  topicId: string
}

export function DisputeReviewDialog({
  open,
  onOpenChange,
  postId,
  topicId,
}: DisputeReviewDialogProps) {
  const t = useTranslations()
  const [state, dispatch] = useReducer(reducer, {
    reason: '',
    claimText: '',
    loading: false,
    error: null,
    submitted: false,
  })
  const turnstile = useTurnstileToken('disputes.create')

  const [closedWhileSending, setClosedWhileSending] = useState(false)
  function changeOpen(next: boolean) {
    setClosedWhileSending(!next && state.loading)
    onOpenChange(next)
  }
  const dismiss = useGuardedDismissal(changeOpen)

  // Only closing starts a reset. Settling while hidden must preserve the result for reopening.
  const isSending = useEffectEvent(() => state.loading)
  useEffect(() => {
    if (open || isSending()) return undefined

    const resetTimeout = setTimeout(() => dispatch({ type: 'reset' }), 300)
    return () => clearTimeout(resetTimeout)
  }, [open])

  async function handleSubmit(e: { preventDefault: () => void }) {
    e.preventDefault()
    if (state.loading || !state.reason || !state.claimText.trim()) return
    dispatch({ type: 'set_loading', value: true })
    dispatch({ type: 'set_error', value: null })
    try {
      await createReviewDispute({
        post_id: postId,
        topic_id: topicId,
        reason: state.reason,
        claim_text: state.claimText,
        cf_turnstile_response: turnstile.token ?? undefined,
      })
      dispatch({ type: 'set_submitted' })
      turnstile.reset()
    } catch (err) {
      dispatch({
        type: 'set_error',
        value: onError(err, {
          display: 'inline',
          fallback: t('extracted.disputes.disputeReviewDialog.failedToSubmit_7ad354a8'),
        }),
      })
      turnstile.reset()
    } finally {
      dispatch({ type: 'set_loading', value: false })
    }
  }

  function handleClose() {
    changeOpen(false)
  }

  return (
    <>
      <UnsavedChangesGuard
        dirty={
          !open &&
          closedWhileSending &&
          !state.loading &&
          !state.submitted &&
          state.claimText !== ''
        }
      />
      <Dialog
        open={open}
        onOpenChange={dismiss.handleOpenChange}
      >
        <DialogContent
          onFocusCapture={dismiss.handleFocusCapture}
          data-pw='dispute-review-dialog'
          onInteractOutside={dismiss.handleSelectDialogOutside}
        >
          <DialogHeader>
            <DialogTitle>
              {t('extracted.disputes.disputeReviewDialog.disputeThisReview_a42b99e3')}
            </DialogTitle>
            <DialogDescription>
              {t('extracted.disputes.disputeReviewDialog.fileAFormalDisputeAsThe_6face10d')}
            </DialogDescription>
          </DialogHeader>
          <DisputeForm
            dismissal={dismiss.guard}
            submitted={state.submitted}
            reason={state.reason}
            claimText={state.claimText}
            loading={state.loading}
            error={state.error}
            turnstile={turnstile}
            onReasonChange={v => dispatch({ type: 'set_reason', value: v })}
            onClaimTextChange={v => dispatch({ type: 'set_claim_text', value: v })}
            onSubmit={handleSubmit}
            onClose={handleClose}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
