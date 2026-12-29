'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { getMissingCopyrightNoticeReasons } from './copyright-notice-missing'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useContentLimits } from '@/hooks/use-content-limits'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { createCopyrightNotice } from '@/lib/api/client/copyright-notices'
import {
  copyrightNoticeTargetInput,
  type CopyrightNoticeResolvedTarget,
} from '@/lib/api/client/copyright-notice-targets'
import onError, { onSuccess } from '@/lib/on-error'
import { DeclarationCheckbox, LabeledInput, LabeledTextarea } from './copyright-form-fields'
import { CopyrightMisrepresentationWarning } from './copyright-misrepresentation-warning'
import { CopyrightNoticeTargetPicker } from './copyright-notice-target-picker'
import { useAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { CopyrightFilerDisclosure } from './copyright-filer-disclosure'
import { CopyrightGuestReceipt } from './copyright-guest-receipt'
import { CopyrightNoticeMissingHint } from './copyright-notice-missing-hint'

export function CopyrightNoticeForm() {
  const router = useRouter()
  const t = useTranslations()
  const { currentUser } = useAuth()
  const turnstile = useTurnstileToken('copyright-notices.create', 'interaction-only')
  const maxTargets = useContentLimits()?.copyright_claimant_targets_max
  const [pending, startTransition] = useTransition()
  const [values, setValues] = useState({
    name: '',
    contact: '',
    email: '',
    work: '',
    signature: '',
    goodFaithBelief: false,
    authorityDeclaration: false,
  })
  const [targets, setTargets] = useState<CopyrightNoticeResolvedTarget[]>([])
  const [guestReceipt, setGuestReceipt] = useState<{ id: string; duplicate: boolean } | null>(null)
  const [isSent, setIsSent] = useState(false)
  const dirty = (Object.values(values).some(Boolean) || targets.length > 0) && !isSent
  const set =
    (key: keyof typeof values) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setValues(current => ({ ...current, [key]: event.target.value }))
  function submit() {
    if (!turnstile.token || pending) return
    startTransition(async () => {
      try {
        const result = await createCopyrightNotice(
          {
            claimant_display_name: values.name.trim(),
            claimant_contact: values.contact.trim(),
            claimant_email: values.email.trim(),
            work_description: values.work.trim(),
            electronic_signature: values.signature.trim(),
            has_good_faith_belief: values.goodFaithBelief,
            has_accuracy_authority_under_penalty_of_perjury: values.authorityDeclaration,
            targets: targets.map(copyrightNoticeTargetInput),
            cf_turnstile_response: turnstile.token ?? undefined,
          },
          currentUser ? `user:${currentUser.id}` : 'guest',
        )
        if (!currentUser) {
          // The case list requires sign-in, so a guest gets the receipt here instead.
          setGuestReceipt({ id: result.copyright_notice.id, duplicate: result.is_duplicate })
          return
        }
        setIsSent(true)
        onSuccess(
          result.is_duplicate
            ? t('extracted.actions.thisNoticeWasAlreadyReceived_eec69af2')
            : t('extracted.actions.noticeReceivedWeWillNotifyYou_6c7ff252'),
        )
        router.push('/copyright/notices')
      } catch (err) {
        onError(err, {
          fallback: t('extracted.actions.weCouldNotSubmitThisNotice_a6f85140'),
          displayMessageByCode: {
            copyright_submission_in_progress: t('shared.copyrightSubmissionInProgress'),
            COPYRIGHT_TARGET_LIMIT_REACHED: t('shared.copyrightTargetLimit'),
          },
          tags: { form: 'copyright-notice' },
        })
        turnstile.reset()
      }
    })
  }
  const missing = getMissingCopyrightNoticeReasons(t, {
    values,
    targetCount: targets.length,
    hasToken: Boolean(turnstile.token),
  })
  if (guestReceipt)
    return (
      <CopyrightGuestReceipt
        noticeId={guestReceipt.id}
        email={values.email.trim()}
        duplicate={guestReceipt.duplicate}
      />
    )

  return (
    <form
      data-pw='copyright-notice-form'
      className='space-y-6'
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <p className='text-sm text-muted-foreground'>
        {t('extracted.actions.thisUsCopyrightProcessIsNot_1d56d677')}
      </p>
      <CopyrightFilerDisclosure currentUser={currentUser} />
      <fieldset
        disabled={pending}
        className='min-w-0 space-y-6'
      >
        <LabeledInput
          id='copyright-name'
          label={t('extracted.actions.fullLegalName_d25010e8')}
          value={values.name}
          onChange={set('name')}
          required
        />
        <LabeledInput
          id='copyright-contact'
          label={t('extracted.actions.mailingAddress_88a4628a')}
          value={values.contact}
          onChange={set('contact')}
          required
        />
        <LabeledInput
          id='copyright-email'
          label={t('extracted.communities.inviteManager.emailAddress_f2488fd4')}
          type='email'
          value={values.email}
          onChange={set('email')}
          required
        />
        <LabeledTextarea
          id='copyright-work'
          label={t('extracted.actions.copyrightedWork_b7b0361f')}
          value={values.work}
          onChange={set('work')}
          required
        />
        <CopyrightNoticeTargetPicker
          targets={targets}
          onChange={setTargets}
          maxTargets={maxTargets}
        />
        <DeclarationCheckbox
          id='copyright-good-faith-belief'
          checked={values.goodFaithBelief}
          onCheckedChange={checked =>
            setValues(current => ({ ...current, goodFaithBelief: checked === true }))
          }
        >
          I have a good-faith belief that use of the material in the manner complained of is not
          authorized by the copyright owner, its agent, or the law.
        </DeclarationCheckbox>
        <DeclarationCheckbox
          id='copyright-authority-declaration'
          checked={values.authorityDeclaration}
          onCheckedChange={checked =>
            setValues(current => ({ ...current, authorityDeclaration: checked === true }))
          }
        >
          I state that the information in this notice is accurate and, under penalty of perjury,
          that I am authorized to act on behalf of the owner of an exclusive right that is allegedly
          infringed.
        </DeclarationCheckbox>
        <LabeledInput
          id='copyright-signature'
          label={t('extracted.actions.electronicSignature_b5a84eb0')}
          value={values.signature}
          onChange={set('signature')}
          required
        />
      </fieldset>
      <CopyrightMisrepresentationWarning kind='notice' />
      <UnsavedChangesGuard dirty={dirty} />
      <TurnstileField turnstile={turnstile} />
      <Button
        data-pw='copyright-notice-form-submit'
        type='submit'
        disabled={pending || missing.length > 0}
      >
        {t('extracted.actions.submitNotice_7b7840f4')}
      </Button>
      <CopyrightNoticeMissingHint missing={missing} />
    </form>
  )
}
