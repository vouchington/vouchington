'use client'

import { changedFields } from '@/lib/changed-fields'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  createAndLinkValidationToReferralProgram,
  createReferralLinkValidation,
  updateReferralLinkValidation,
  type ReferralLinkValidation,
} from '@/lib/api/client/referral-link-validations'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { referralValidationHref } from '@/lib/links/entity-href'

interface ValidationFormProps {
  existing?: ReferralLinkValidation | null
  onSaved?: (validation: ReferralLinkValidation) => void
  programSlug: string
  /** If set, the newly created validation will be linked to this referral program. */
  referralProgramId?: string | null
}

export function ValidationForm({
  existing,
  onSaved,
  programSlug,
  referralProgramId,
}: ValidationFormProps) {
  const t = useTranslations()
  const { replace, push } = useRouter()
  const [slug, setSlug] = useState(existing?.slug ?? '')
  const [userHelpText, setUserHelpText] = useState(existing?.user_help_text ?? '')
  const [isPending, startTransition] = useTransition()
  const [saved, setSaved] = useState({ slug, user_help_text: userHelpText })

  function handleSubmit(e: { preventDefault(): void }) {
    e.preventDefault()
    if (!slug.trim()) return

    startTransition(async () => {
      try {
        if (existing) {
          const draft = {
            slug: slug.trim(),
            user_help_text: userHelpText.trim(),
          }
          const result = await updateReferralLinkValidation(
            existing.id,
            changedFields(saved, draft),
          )
          setSaved({
            slug: result.validation.slug,
            user_help_text: result.validation.user_help_text,
          })
          setSlug(result.validation.slug)
          setUserHelpText(result.validation.user_help_text)
          onSuccess(
            t('extracted.referralLinkValidations.validationForm.validationUpdated_81a195cb'),
          )
          onSaved?.(result.validation)
          replace(referralValidationHref(programSlug, result.validation))
        } else {
          let validation: ReferralLinkValidation
          if (referralProgramId) {
            const result = await createAndLinkValidationToReferralProgram(referralProgramId, {
              slug: slug.trim(),
              user_help_text: userHelpText.trim() || undefined,
            })
            validation = result.validation
          } else {
            const result = await createReferralLinkValidation({
              slug: slug.trim(),
              user_help_text: userHelpText.trim() || undefined,
            })
            validation = result.validation
          }
          setSaved({ slug, user_help_text: userHelpText })
          onSuccess(
            t('extracted.referralLinkValidations.validationForm.validationCreated_30231380'),
          )
          onSaved?.(validation)
          push(referralValidationHref(programSlug, validation))
        }
      } catch (err) {
        onError(err, {
          fallback: t(
            'extracted.referralLinkValidations.validationForm.failedToSaveValidation_5f2bde32',
          ),
        })
      }
    })
  }

  return (
    <form
      onSubmit={handleSubmit}
      className='space-y-4'
    >
      <fieldset
        disabled={isPending}
        className='min-w-0 space-y-4'
      >
        <div className='space-y-2'>
          <Label htmlFor='validation-slug'>
            {t('extracted.referralLinkValidations.validationForm.slug_d15387ec')}
          </Label>
          <Input
            id='validation-slug'
            type='text'
            placeholder={t(
              'extracted.referralLinkValidations.validationForm.eGChaseSapphire_1063fe9a',
            )}
            value={slug}
            onChange={e => {
              setSlug(e.target.value)
            }}
            required
            data-pw='validation-form-slug'
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='validation-user-help-text'>
            {t('extracted.referralLinkValidations.validationForm.userHelpText_f4348908')}
          </Label>
          <Textarea
            id='validation-user-help-text'
            placeholder={t(
              'extracted.referralLinkValidations.validationForm.describeWhereTheUserCanFind_b0d03585',
            )}
            value={userHelpText}
            onChange={e => {
              setUserHelpText(e.target.value)
            }}
            rows={3}
            data-pw='validation-form-user-help-text'
          />
        </div>
      </fieldset>
      <UnsavedChangesGuard dirty={slug !== saved.slug || userHelpText !== saved.user_help_text} />
      <Button
        type='submit'
        loading={isPending}
        disabled={isPending || !slug.trim()}
        data-pw='validation-form-submit'
      >
        {isPending
          ? t('extracted.referralLinkValidations.validationForm.saving_dc85af8f')
          : existing
            ? t('extracted.referralLinkValidations.validationForm.update_c1c1009d')
            : t('extracted.referralLinkValidations.validationForm.create_4759498a')}
      </Button>
    </form>
  )
}
