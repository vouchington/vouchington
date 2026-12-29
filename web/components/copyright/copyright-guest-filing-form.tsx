'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import {
  submitCopyrightGuestFiling,
  type CopyrightGuestFilingKind,
} from '@/lib/api/client/copyright-guest'
import onError, { onSuccess } from '@/lib/on-error'
import { LabeledInput, LabeledTextarea } from './copyright-form-fields'

export function CopyrightGuestFilingForm({ noticeId }: { noticeId: string }) {
  const t = useTranslations()
  const filingKinds: { value: CopyrightGuestFilingKind; label: string }[] = [
    { value: 'supplement', label: t('extracted.actions.correction_ca2f55c8') },
    { value: 'withdrawal', label: t('copyright.staff.correspondenceKind.withdrawal') },
    { value: 'court_or_ccb_hold', label: t('extracted.actions.courtOrCcbFiling_4d30ddab') },
  ]

  const turnstile = useTurnstileToken('copyright-notices.guest-filing')
  const [token, setToken] = useState('')
  const [kind, setKind] = useState<CopyrightGuestFilingKind>('supplement')
  const [statement, setStatement] = useState('')
  const [pending, startTransition] = useTransition()
  function submit() {
    if (!token.trim() || !statement.trim() || !turnstile.token || pending) return
    startTransition(async () => {
      try {
        await submitCopyrightGuestFiling({
          noticeId,
          token: token.trim(),
          kind,
          statement: statement.trim(),
          cf_turnstile_response: turnstile.token ?? undefined,
        })
        onSuccess(t('extracted.actions.filingReceivedItDoesNotChange_9db8c925'))
        setStatement('')
        turnstile.reset()
      } catch (err) {
        onError(err, { fallback: t('extracted.actions.couldNotFile_dd2c9a54') })
      }
    })
  }
  return (
    <form
      className='space-y-4'
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <fieldset
        disabled={pending}
        className='min-w-0 space-y-4'
      >
        <LabeledInput
          id='guest-capability-token'
          label={t('extracted.actions.caseAccessToken_ca33728f')}
          autoComplete='off'
          type='password'
          value={token}
          onChange={event => setToken(event.target.value)}
        />
        <div className='space-y-1'>
          <Label htmlFor='guest-filing-kind'>{t('extracted.actions.filing_5903914f')}</Label>
          <Select
            value={kind}
            disabled={pending}
            onValueChange={value => setKind(value as CopyrightGuestFilingKind)}
          >
            <SelectTrigger id='guest-filing-kind'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {filingKinds.map(option => (
                <SelectItem
                  key={option.value}
                  value={option.value}
                >
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <LabeledTextarea
          id='guest-filing-statement'
          label={t('extracted.appeals.appealForm.statement_6171b2a4')}
          value={statement}
          onChange={event => setStatement(event.target.value)}
        />
      </fieldset>
      <UnsavedChangesGuard dirty={statement !== ''} />
      <TurnstileField turnstile={turnstile} />
      <Button
        data-pw='copyright-guest-filing-form-submit'
        type='submit'
        disabled={pending}
      >
        {t('extracted.actions.submitFiling_6f25d105')}
      </Button>
    </form>
  )
}
