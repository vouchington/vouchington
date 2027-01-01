'use client'

import Link from 'next/link'
import { unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import type { UrlVouchResponseBody } from '@/types/api-responses'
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
import onError from '@/lib/on-error'

const URL_MAX_LENGTH = 2083

/** People type `example.com/page` as often as they paste a full address. */
function withScheme(address: string): string {
  return /^[a-z][a-z\d+.-]*:\/\//iu.test(address) ? address : `https://${address}`
}

export function VouchLinkForm({ onChange }: { onChange?: (urlId: string) => void }) {
  const [saved, setSaved] = useState<UrlVouchResponseBody | null>(null)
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
      const result = await vouchForLink(withScheme(trimmed))
      setSaved(result)
      publish(result)
    } catch (err) {
      if (isEmailVerificationRequired(err)) emailRecovery?.openEmailVerificationRecovery()
      else onError(err, { fallback: t('shared.webSearch.vouch.failed') })
    } finally {
      setIsSaving(false)
    }
  }

  function publish(result: UrlVouchResponseBody) {
    window.dispatchEvent(new CustomEvent('url-vouch-changed', { detail: result }))
    onChange?.(result.url_id)
    router.refresh()
  }

  async function undo() {
    if (!saved || isSaving) return
    setIsSaving(true)
    try {
      await unbookmarkEntity('url', saved.url_id, 'vouch')
      publish({
        ...saved,
        vouches: { count: Math.max(0, saved.vouches.count - 1), viewer_vouch_url_id: null },
      })
      setSaved(null)
    } catch (err) {
      onError(err, { fallback: t('shared.webSearch.vouch.failed') })
    } finally {
      setIsSaving(false)
    }
  }

  if (saved)
    return (
      <div className='min-w-0 space-y-3'>
        <output
          ref={focusIfLost}
          tabIndex={-1}
          className='block space-y-1 rounded-sm'
        >
          <span className='block'>{t('shared.webSearch.vouch.saved')}</span>
          <span className='line-clamp-2 wrap-anywhere font-medium'>
            {saved.title ?? address.trim()}
          </span>
        </output>
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            variant='outline'
            disabled={isSaving}
            onClick={undo}
            data-pw='vouch-link-undo'
          >
            {t('shared.webSearch.vouch.undo')}
          </Button>
          <Link
            className='text-primary underline'
            href='/my/urls/vouched'
            prefetch={false}
            data-pw='vouch-link-list'
          >
            {t('shared.webSearch.vouch.list')}
          </Link>
          <Button
            disabled={isSaving}
            onClick={() => {
              setAddress('')
              setSaved(null)
            }}
          >
            {t('shared.webSearch.vouch.another')}
          </Button>
        </div>
      </div>
    )

  return (
    <form
      onSubmit={submit}
      data-pw='vouch-link-form'
    >
      <fieldset
        disabled={isSaving}
        className='min-w-0 space-y-1'
      >
        <Label htmlFor={inputId}>{t('shared.webSearch.vouch.address')}</Label>
        <div className='flex flex-col gap-2 sm:flex-row'>
          <Input
            ref={focusIfLost}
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
            className='min-w-0 sm:flex-1'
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
