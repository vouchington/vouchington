'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useEffect, useEffectEvent, useRef, useState, type SubmitEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import { getProofDeadlineSettings, requestPostProof } from '@/lib/api/client/post-proof'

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
  const editedDeadline = useRef(false)
  const defaultHours = useRef<number | null>(null)
  const [minimumHours, setMinimumHours] = useState<number | null>(null)
  const [settingsError, setSettingsError] = useState(false)
  const [settingsRevision, setSettingsRevision] = useState(0)
  const [requested, setRequested] = useState(requestedUntil ?? null)
  const [busy, setBusy] = useState(false)
  const [invalidDeadline, setInvalidDeadline] = useState(false)
  const reportLoadError = useEffectEvent((err: unknown) => {
    onError(err, { fallback: t('shared.proof.loadFailed') })
  })

  useEffect(() => {
    if (requestedUntil) return
    const controller = new AbortController()
    getProofDeadlineSettings(controller.signal)
      .then(settings => {
        if (controller.signal.aborted) return
        setMinimumHours(settings.minimumHours)
        defaultHours.current = settings.defaultHours
        const date = new Date(Date.now() + settings.defaultHours * 3_600_000 + 59_999)
        const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
        if (!editedDeadline.current) setDeadline(local.toISOString().slice(0, 16))
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setSettingsError(true)
          reportLoadError(err)
        }
      })
    return () => controller.abort()
  }, [requestedUntil, settingsRevision])
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const date =
      !editedDeadline.current && defaultHours.current !== null
        ? new Date(Date.now() + defaultHours.current * 3_600_000 + 60_000)
        : new Date(deadline)
    if (
      !deadline ||
      minimumHours === null ||
      !Number.isFinite(date.getTime()) ||
      date.getTime() < Date.now() + minimumHours * 3_600_000
    ) {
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
  if (settingsError)
    return (
      <Button
        type='button'
        onClick={() => {
          setSettingsError(false)
          setSettingsRevision(value => value + 1)
        }}
      >
        {t('shared.proof.retryLoad')}
      </Button>
    )
  return (
    <form
      onSubmit={submit}
      className='space-y-2'
    >
      <fieldset
        disabled={busy}
        className='min-w-0 space-y-2'
      >
        <Label htmlFor={`proof-deadline-${reportId}`}>{t('shared.proof.deadline')}</Label>
        <Input
          id={`proof-deadline-${reportId}`}
          type='datetime-local'
          required
          value={deadline}
          onChange={event => {
            editedDeadline.current = true
            setDeadline(event.target.value)
          }}
        />
        {invalidDeadline && (
          <p role='alert'>{t('shared.proof.minimumDeadline', { hours: minimumHours })}</p>
        )}
      </fieldset>
      <Button
        type='submit'
        disabled={disabled || busy || !deadline || minimumHours === null}
      >
        {t('shared.proof.request')}
      </Button>
    </form>
  )
}
