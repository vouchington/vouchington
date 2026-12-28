'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { createCopyrightEuRedress } from '@/lib/api/client/copyright-notices'
import onError, { onSuccess } from '@/lib/on-error'

export function CopyrightEuComplaintForm({ noticeId }: { noticeId: string }) {
  const t = useTranslations()
  const router = useRouter()
  const turnstile = useTurnstileToken('copyright-eu-redress.create')
  const [explanation, setExplanation] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [pending, startTransition] = useTransition()
  function submit() {
    if (!explanation.trim() || !turnstile.token || pending || submitted) return
    startTransition(async () => {
      try {
        const result = await createCopyrightEuRedress(noticeId, {
          explanation: explanation.trim(),
          cf_turnstile_response: turnstile.token ?? undefined,
        })
        setSubmitted(true)
        turnstile.reset()
        onSuccess(
          result.copyright_eu_redress_request.is_duplicate
            ? t('extracted.actions.thisComplaintWasAlreadyReceived_092fe1cc')
            : t('extracted.actions.complaintReceivedAModeratorWillReview_28868692'),
        )
        router.push(`/copyright/notices/${noticeId}`)
      } catch (err) {
        onError(err, {
          fallback: t('extracted.actions.weCouldNotSubmitThisComplaint_0ccbc180'),
          tags: { form: 'copyright-eu-complaint' },
        })
        turnstile.reset()
      }
    })
  }
  return (
    <form
      className='space-y-4'
      data-pw='copyright-eu-complaint-form'
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <p>{t('extracted.actions.aModeratorWillReviewYourComplaint_8a323ee3')}</p>
      <div className='space-y-1'>
        <Label htmlFor='copyright-eu-complaint-explanation'>
          {t('extracted.actions.whyShouldThisDecisionBeChanged_9c492750')}
        </Label>
        <Textarea
          id='copyright-eu-complaint-explanation'
          value={explanation}
          onChange={event => setExplanation(event.target.value)}
          maxLength={50000}
          required
          disabled={pending || submitted}
        />
      </div>
      <UnsavedChangesGuard dirty={explanation !== '' && !submitted} />
      <TurnstileField turnstile={turnstile} />
      <Button
        data-pw='copyright-eu-complaint-form-submit'
        type='submit'
        size='touchSm'
        disabled={pending || submitted || !explanation.trim() || !turnstile.token}
      >
        {t('extracted.actions.submitComplaint_71cdc6db')}
      </Button>
    </form>
  )
}
