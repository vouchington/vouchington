'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useState, type SubmitEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import { requestPostProof } from '@/lib/api/client/post-proof'

export function ReportProofRequest({
  reportId,
  requestedUntil,
  disabled,
}: {
  reportId: string
  requestedUntil?: string | null
  disabled: boolean
}) {
  const t = useTranslations()
  const locale = useUiLocale()
  const [deadline, setDeadline] = useState('')
  const [requested, setRequested] = useState(requestedUntil ?? null)
  const [busy, setBusy] = useState(false)
  const [invalidDeadline, setInvalidDeadline] = useState(false)
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const date = new Date(deadline)
    if (!deadline || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
      setInvalidDeadline(true)
      return
    }
    setInvalidDeadline(false)
    setBusy(true)
    try {
      const iso = date.toISOString()
      await requestPostProof(reportId, iso)
      setRequested(iso)
      onSuccess(t('shared.proof.requestSuccess'))
    } catch (err) {
      onError(err, { fallback: t('shared.proof.requestFailed') })
    } finally {
      setBusy(false)
    }
  }
  if (requested)
    return (
      <p>{t('shared.proof.requestedUntil', { deadline: formatUtcDateTime(requested, locale) })}</p>
    )
  return (
    <form
      onSubmit={submit}
      className='space-y-2'
    >
      <Label htmlFor={`proof-deadline-${reportId}`}>{t('shared.proof.deadline')}</Label>
      <Input
        id={`proof-deadline-${reportId}`}
        type='datetime-local'
        required
        value={deadline}
        onChange={event => setDeadline(event.target.value)}
      />
      {invalidDeadline && <p role='alert'>{t('shared.proof.invalidDeadline')}</p>}
      <Button
        type='submit'
        disabled={disabled || busy || !deadline}
      >
        {t('shared.proof.request')}
      </Button>
    </form>
  )
}
