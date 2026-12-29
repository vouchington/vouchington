'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { createCopyrightCounterNotice } from '@/lib/api/client/copyright-notices'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import { DeclarationCheckbox, LabeledInput } from './copyright-form-fields'
import { TargetScopeSelector } from './copyright-appeal-form'
import { CopyrightMisrepresentationWarning } from './copyright-misrepresentation-warning'
import { useCopyrightTargetSelection } from './copyright-target-selection'

export function CopyrightCounterNoticeForm({
  noticeId,
  targetIds,
}: {
  noticeId: string
  targetIds: string[]
}) {
  const router = useRouter()
  const t = useTranslations()
  const turnstile = useTurnstileToken('copyright-notices.counter-notice')
  const [submitted, setSubmitted] = useState(false)
  const [values, setValues] = useState({ name: '', address: '', telephone: '', signature: '' })
  const [selectedTargetIds, setSelectedTargetIds] = useCopyrightTargetSelection(targetIds)
  const [declarations, setDeclarations] = useState({
    misidentification: false,
    jurisdiction: false,
    service: false,
  })
  const [pending, startTransition] = useTransition()
  const set = (key: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setValues(current => ({ ...current, [key]: event.target.value }))
  function submit() {
    if (!turnstile.token || pending || submitted) return
    startTransition(async () => {
      try {
        const result = await createCopyrightCounterNotice(noticeId, {
          name: values.name.trim(),
          address: values.address.trim(),
          telephone: values.telephone.trim(),
          electronic_signature: values.signature.trim(),
          good_faith_misidentification_under_penalty_of_perjury: declarations.misidentification,
          consent_to_federal_jurisdiction: declarations.jurisdiction,
          consent_to_service_of_process: declarations.service,
          target_ids: selectedTargetIds,
          cf_turnstile_response: turnstile.token ?? undefined,
        })
        setSubmitted(true)
        turnstile.reset()
        onSuccess(
          result.is_duplicate
            ? t('extracted.actions.thisCounterNoticeWasAlreadyReceived_e4b3c6dc')
            : t('extracted.actions.counterNoticeReceivedAModeratorWill_9c34e46d'),
        )
        router.push(`/copyright/notices/${noticeId}`)
      } catch (err) {
        onError(err, {
          fallback: t('extracted.actions.weCouldNotSubmitThisCounter_f96b49b1'),
          displayMessageByCode: {
            copyright_submission_in_progress: t('shared.copyrightSubmissionInProgress'),
          },
          tags: { form: 'copyright-counter-notice' },
        })
        turnstile.reset()
      }
    })
  }
  const complete = Object.values(values).every(value => value.trim())
  const declared = Object.values(declarations).every(Boolean)
  return (
    <form
      className='space-y-3'
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <fieldset
        disabled={submitted || pending}
        className='min-w-0 space-y-3 border-0 p-0'
      >
        <p className='text-sm text-muted-foreground'>
          A counter-notice states that material was removed by mistake or misidentification. It
          includes consent to federal jurisdiction and service of process.
        </p>
        <p className='text-sm text-muted-foreground'>
          If accepted, we will forward your name, address, telephone number, electronic signature,
          and declarations to the original claimant or their agent.
        </p>
        <LabeledInput
          id='copyright-counter-name'
          label={t('extracted.actions.fullLegalName_d25010e8')}
          value={values.name}
          onChange={set('name')}
        />
        <div className='space-y-1'>
          <Label htmlFor='copyright-counter-address'>
            {t('extracted.actions.mailingAddress_88a4628a')}
          </Label>
          <Textarea
            id='copyright-counter-address'
            value={values.address}
            onChange={event => setValues(current => ({ ...current, address: event.target.value }))}
            required
          />
        </div>
        <LabeledInput
          id='copyright-counter-telephone'
          label={t('extracted.actions.telephone_84ecd632')}
          value={values.telephone}
          onChange={set('telephone')}
        />
        <LabeledInput
          id='copyright-counter-signature'
          label={t('extracted.actions.electronicSignature_b5a84eb0')}
          value={values.signature}
          onChange={set('signature')}
        />
        <DeclarationCheckbox
          id='copyright-counter-misidentification'
          checked={declarations.misidentification}
          onCheckedChange={checked =>
            setDeclarations(current => ({ ...current, misidentification: checked === true }))
          }
        >
          I state under penalty of perjury that I have a good-faith belief the material was removed
          or disabled because of mistake or misidentification.
        </DeclarationCheckbox>
        <TargetScopeSelector
          targetIds={targetIds}
          selectedTargetIds={selectedTargetIds}
          onChange={setSelectedTargetIds}
        />
        <DeclarationCheckbox
          id='copyright-counter-jurisdiction'
          checked={declarations.jurisdiction}
          onCheckedChange={checked =>
            setDeclarations(current => ({ ...current, jurisdiction: checked === true }))
          }
        >
          {t('shared.pages.copyright.jurisdiction')}
        </DeclarationCheckbox>
        <DeclarationCheckbox
          id='copyright-counter-service'
          checked={declarations.service}
          onCheckedChange={checked =>
            setDeclarations(current => ({ ...current, service: checked === true }))
          }
        >
          I accept service of process from the person who submitted the original notice or that
          person&apos;s agent.
        </DeclarationCheckbox>
        <CopyrightMisrepresentationWarning kind='counter_notice' />
        <TurnstileField turnstile={turnstile} />
        <Button
          data-pw='copyright-response-forms-submit'
          type='submit'
          disabled={
            submitted ||
            pending ||
            !complete ||
            selectedTargetIds.length === 0 ||
            !turnstile.token ||
            !declared
          }
        >
          {t('extracted.actions.submitCounterNotice_6db092fa')}
        </Button>
      </fieldset>
      <UnsavedChangesGuard dirty={Object.values(values).some(Boolean) && !submitted} />
    </form>
  )
}
