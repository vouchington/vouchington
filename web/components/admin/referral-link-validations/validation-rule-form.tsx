'use client'

import { ruleChanges, ruleDraft, ruleInput } from './validation-rule-draft'
import { useState } from 'react'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  createReferralLinkValidationRule,
  updateReferralLinkValidationRule,
  type ReferralLinkValidationRule,
} from '@/lib/api/client/referral-link-validations'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { RuleTypeSelect } from './rule-type-select'

interface ValidationRuleFormProps {
  validationId: string
  existing?: ReferralLinkValidationRule | null
  onSaved?: (rule: ReferralLinkValidationRule) => void
  onCancel?: () => void
}

export function ValidationRuleForm({
  validationId,
  existing,
  onSaved,
  onCancel,
}: ValidationRuleFormProps) {
  const t = useTranslations()
  const [draft, setDraft] = useState(() => ruleDraft(existing))
  const { hostname, pathname, ruleType, userErrorText, exampleUrlsText } = draft
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(draft)
  const dirty =
    hostname !== saved.hostname ||
    pathname !== saved.pathname ||
    userErrorText !== saved.userErrorText ||
    exampleUrlsText !== saved.exampleUrlsText

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!hostname.trim() || !pathname.trim()) return

    setSaving(true)

    try {
      let result: { validation_rule: ReferralLinkValidationRule }
      if (existing) {
        result = await updateReferralLinkValidationRule(
          validationId,
          existing.id,
          ruleChanges(saved, draft),
        )
        const updated = ruleDraft(result.validation_rule)
        setSaved(updated)
        setDraft(updated)
        onSuccess(t('extracted.referralLinkValidations.validationRuleForm.ruleUpdated_cb3de6df'))
      } else {
        result = await createReferralLinkValidationRule(validationId, ruleInput(draft))
        setSaved(draft)
        onSuccess(t('extracted.referralLinkValidations.validationRuleForm.ruleCreated_1d0e14f1'))
      }
      setSaving(false)
      onSaved?.(result.validation_rule)
    } catch (err) {
      onError(err, {
        fallback: t(
          'extracted.referralLinkValidations.validationRuleForm.failedToSaveRule_bf356f1f',
        ),
      })
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className='space-y-4'
    >
      <fieldset
        disabled={saving}
        className='min-w-0 space-y-4'
      >
        <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
          <div className='space-y-2'>
            <Label htmlFor='rule-hostname'>
              {t('extracted.referralLinkValidations.validationRuleForm.hostname_2db53355')}
            </Label>
            <Input
              id='rule-hostname'
              type='text'
              placeholder={t(
                'extracted.referralLinkValidations.validationRuleForm.eGReferChaseCom_355017cb',
              )}
              value={hostname}
              onChange={e => setDraft({ ...draft, hostname: e.target.value })}
              required
              data-pw='rule-form-hostname'
            />
          </div>
          <div className='space-y-2'>
            <Label htmlFor='rule-pathname'>
              {t('extracted.referralLinkValidations.validationRuleForm.pathnameSqlLike_a234b007')}
            </Label>
            <Input
              id='rule-pathname'
              type='text'
              placeholder={t(
                'extracted.referralLinkValidations.validationRuleForm.eGRefer_46e0030b',
              )}
              value={pathname}
              onChange={e => setDraft({ ...draft, pathname: e.target.value })}
              required
              data-pw='rule-form-pathname'
            />
          </div>
        </div>
        <RuleTypeSelect
          value={ruleType}
          onValueChange={value => setDraft({ ...draft, ruleType: value })}
        />
        <div className='space-y-2'>
          <Label htmlFor='rule-user-error-text'>
            {t('extracted.referralLinkValidations.validationRuleForm.userErrorText_08a2668f')}
          </Label>
          <Input
            id='rule-user-error-text'
            type='text'
            placeholder={t(
              'extracted.referralLinkValidations.validationRuleForm.shownWhenUrlFailsValidation_a110a593',
            )}
            value={userErrorText}
            onChange={e => setDraft({ ...draft, userErrorText: e.target.value })}
            data-pw='rule-form-user-error-text'
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='rule-example-urls'>
            {t(
              'extracted.referralLinkValidations.validationRuleForm.exampleUrlsOnePerLine_2541faba',
            )}
          </Label>
          <Textarea
            id='rule-example-urls'
            placeholder={t(
              'extracted.referralLinkValidations.validationRuleForm.httpsReferChaseComReferRef_f00f3e03',
            )}
            value={exampleUrlsText}
            onChange={e => setDraft({ ...draft, exampleUrlsText: e.target.value })}
            rows={3}
            data-pw='rule-form-example-urls'
          />
        </div>
      </fieldset>
      <UnsavedChangesGuard dirty={dirty} />
      <div className='flex gap-2'>
        <Button
          type='submit'
          loading={saving}
          disabled={
            saving ||
            !hostname.trim() ||
            !pathname.trim() ||
            (ruleType !== 'valid' && !userErrorText.trim())
          }
          data-pw='rule-form-submit'
        >
          {saving
            ? t('extracted.referralLinkValidations.validationRuleForm.saving_dc85af8f')
            : existing
              ? t('extracted.referralLinkValidations.validationRuleForm.update_c1c1009d')
              : t('extracted.referralLinkValidations.validationRuleForm.addRule_968c3cb8')}
        </Button>
        {onCancel && (
          <Button
            type='button'
            variant='outline'
            disabled={saving}
            onClick={onCancel}
            data-pw='rule-form-cancel'
          >
            {t('extracted.referralLinkValidations.validationRuleForm.cancel_19766ed6')}
          </Button>
        )}
      </div>
    </form>
  )
}
