'use client'

import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { vouchForLink } from '@/lib/api/client/url-vouches'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'

const URL_MAX_LENGTH = 2083

/** People type `example.com/page` as often as they paste a full address. */
function withScheme(address: string): string {
  return /^[a-z][a-z\d+.-]*:\/\//iu.test(address) ? address : `https://${address}`
}

export function VouchLinkForm() {
  const t = useTranslations()
  const router = useRouter()
  const emailRecovery = useEmailVerificationRecovery()
  const inputId = useId()
  const [address, setAddress] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = address.trim()
    if (!trimmed || isSaving) return
    setIsSaving(true)
    try {
      await vouchForLink(withScheme(trimmed))
      setAddress('')
      onSuccess(t('shared.webSearch.vouch.saved'))
      router.refresh()
    } catch (err) {
      if (isEmailVerificationRequired(err)) emailRecovery?.openEmailVerificationRecovery()
      else onError(err, { fallback: t('shared.webSearch.vouch.failed') })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      data-pw='vouch-link-form'
    >
      <fieldset
        disabled={isSaving}
        className='min-w-0 space-y-1'
      >
        <Label htmlFor={inputId}>{t('shared.webSearch.vouch.formLabel')}</Label>
        <div className='flex gap-2'>
          <Input
            id={inputId}
            name='url'
            inputMode='url'
            autoComplete='off'
            autoCapitalize='none'
            spellCheck={false}
            required
            maxLength={URL_MAX_LENGTH}
            placeholder='https://example.com/page'
            value={address}
            onChange={event => setAddress(event.target.value)}
            className='min-w-0 flex-1'
            data-pw='vouch-link-input'
          />
          <Button
            type='submit'
            loading={isSaving}
            disabled={isSaving || address.trim() === ''}
            data-pw='vouch-link-submit'
          >
            {isSaving ? t('shared.webSearch.vouch.saving') : t('shared.webSearch.vouch.action')}
          </Button>
        </div>
      </fieldset>
    </form>
  )
}
