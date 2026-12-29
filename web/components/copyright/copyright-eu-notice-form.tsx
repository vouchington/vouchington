'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { useAuth } from '@/lib/auth/context'
import { createCopyrightEuNotice } from '@/lib/api/client/copyright-notices'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import { DeclarationCheckbox, LabeledInput, LabeledTextarea } from './copyright-form-fields'
import { CopyrightEuGuestReceipt } from './copyright-eu-guest-receipt'

export function CopyrightEuNoticeForm() {
  const router = useRouter()
  const t = useTranslations()
  const { currentUser } = useAuth()
  const turnstile = useTurnstileToken('copyright-eu-notices.create')
  const [pending, startTransition] = useTransition()
  const [values, setValues] = useState({
    name: '',
    email: '',
    contact: '',
    work: '',
    grounds: '',
    hostedUseUrl: '',
    goodFaith: false,
  })
  const [guestReceipt, setGuestReceipt] = useState<{ id: string; duplicate: boolean } | null>(null)
  const [isSent, setIsSent] = useState(false)
  const set =
    (key: 'name' | 'email' | 'contact' | 'work' | 'grounds' | 'hostedUseUrl') =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setValues(current => ({ ...current, [key]: event.target.value }))

  function submit() {
    if (!turnstile.token || !values.goodFaith || pending) return
    startTransition(async () => {
      try {
        const response = await createCopyrightEuNotice({
          notifier_name: values.name.trim(),
          notifier_email: values.email.trim(),
          contact: values.contact.trim(),
          content_description: values.work.trim(),
          grounds: values.grounds.trim(),
          hosted_use_url: values.hostedUseUrl.trim(),
          has_good_faith_statement: true,
          cf_turnstile_response: turnstile.token ?? undefined,
        })
        const notice = response.copyright_eu_notice
        if (!currentUser) {
          setGuestReceipt({ id: notice.notice_id, duplicate: notice.is_duplicate })
          return
        }
        setIsSent(true)
        onSuccess(
          notice.is_duplicate
            ? t('extracted.actions.thisNoticeWasAlreadyReceived_eec69af2')
            : t('extracted.actions.noticeReceivedWeWillEmailYou_3e3a5007'),
        )
        router.push(`/copyright/notices/${notice.notice_id}`)
      } catch (err) {
        onError(err, {
          fallback: t('extracted.actions.weCouldNotSubmitThisNotice_a6f85140'),
          displayMessageByCode: {
            copyright_submission_in_progress: t('shared.copyrightSubmissionInProgress'),
          },
          tags: { form: 'copyright-eu-notice' },
        })
        turnstile.reset()
      }
    })
  }

  if (guestReceipt)
    return (
      <CopyrightEuGuestReceipt
        noticeId={guestReceipt.id}
        email={values.email.trim()}
        duplicate={guestReceipt.duplicate}
      />
    )

  return (
    <form
      data-pw='copyright-eu-notice-form'
      className='space-y-4'
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <p className='text-sm text-muted-foreground'>
        {t('extracted.actions.aModeratorReviewsEachNoticeWe_ec826e7c')}
      </p>
      <fieldset
        disabled={pending}
        className='min-w-0 space-y-4'
      >
        <LabeledInput
          id='eu-notifier-name'
          label={t('extracted.actions.yourName_2c6b2e25')}
          value={values.name}
          onChange={set('name')}
          maxLength={200}
          required
        />
        <LabeledInput
          id='eu-notifier-email'
          label={t('extracted.communities.inviteManager.emailAddress_f2488fd4')}
          type='email'
          value={values.email}
          onChange={set('email')}
          maxLength={254}
          required
        />
        <LabeledTextarea
          id='eu-contact'
          label={t('extracted.actions.contactDetails_9681395d')}
          value={values.contact}
          onChange={set('contact')}
          required
        />
        <LabeledTextarea
          id='eu-work'
          label={t('extracted.actions.copyrightedWork_b7b0361f')}
          value={values.work}
          onChange={set('work')}
          required
        />
        <LabeledTextarea
          id='eu-grounds'
          label={t('extracted.actions.whyThisUseInfringesYourRights_54de8dff')}
          value={values.grounds}
          onChange={set('grounds')}
          required
        />
        <LabeledInput
          id='eu-hosted-use-url'
          label={t('extracted.actions.exactUrlOfTheMaterialOn_a82073d0')}
          type='url'
          value={values.hostedUseUrl}
          onChange={set('hostedUseUrl')}
          required
        />
        <DeclarationCheckbox
          id='eu-good-faith-statement'
          checked={values.goodFaith}
          onCheckedChange={checked =>
            setValues(current => ({ ...current, goodFaith: checked === true }))
          }
        >
          I believe in good faith that the information and allegations in this notice are accurate
          and complete.
        </DeclarationCheckbox>
      </fieldset>
      <UnsavedChangesGuard dirty={Object.values(values).some(Boolean) && !isSent} />
      <TurnstileField turnstile={turnstile} />
      <Button
        data-pw='copyright-eu-notice-form-submit'
        type='submit'
        disabled={pending || !turnstile.token || !values.goodFaith}
      >
        {t('extracted.actions.submitEuNotice_46645b82')}
      </Button>
    </form>
  )
}
