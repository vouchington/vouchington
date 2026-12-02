'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { createSource } from '@/lib/api/client'
import { getSourceImportErrorMessages, waitForSourceImport } from '@/lib/api/client/source-import'
import onError, { onSuccess as onSuccessToast } from '@/lib/on-error'
import { topicHref } from '@/lib/links/entity-href'
import { ADD_SOURCE_CONTENT, type AddSourceKind } from './add-source-content'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import {
  readContributionQuotaError,
  type ContributionQuotaError,
} from '@/lib/api/contribution-limit-message'
import { ContributionQuotaAlert } from '@/components/shared/contribution-quota-alert'

export function AddSourceForm({
  kind,
  onSuccess,
}: {
  kind: AddSourceKind
  onSuccess?: () => void
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { push } = useRouter()
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [quotaError, setQuotaError] = useState<ContributionQuotaError | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const content = ADD_SOURCE_CONTENT[kind]

  useEffect(() => () => controllerRef.current?.abort(), [])

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (loading || !url.trim()) return
    setQuotaError(null)
    setLoading(true)
    const controller = new AbortController()
    controllerRef.current = controller
    try {
      const result = await createSource({ rss_feed_url: url.trim(), follow: true })
      const completion = await waitForSourceImport(result, controller.signal)
      setUrl('')
      setLoading(false)
      onSuccess?.()
      onSuccessToast(t('extracted.sources.addSourceForm.sourceAddedSuccessfully_1817e3b7'))
      if (completion.topicSlug) {
        push(topicHref({ topic_type: 'rss_feed', slug: completion.topicSlug }))
      }
    } catch (err) {
      if (controller.signal.aborted) return
      const quota = readContributionQuotaError(t, uiLocale, err, 'source')
      if (quota) {
        setQuotaError(quota)
        setLoading(false)
        return
      }
      onError(err, {
        fallback: t('extracted.sources.addSourceForm.failedToAddSource_206b335b'),
        displayMessageByCode: getSourceImportErrorMessages(t),
        tags: { form: 'add-source' },
      })
      setLoading(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className='space-y-4'
    >
      <div className='space-y-2'>
        <Label htmlFor='add-source-url'>{content.inputLabel}</Label>
        <Input
          id='add-source-url'
          type='url'
          value={url}
          onChange={e => {
            setUrl(e.target.value)
            if (quotaError) setQuotaError(null)
          }}
          placeholder={content.inputPlaceholder}
          data-pw='add-source-form-url'
        />
      </div>
      {quotaError && (
        <ContributionQuotaAlert
          quotaError={quotaError}
          dataPw='add-source-quota-error'
        />
      )}
      <Button
        type='submit'
        size='touch'
        loading={loading}
        disabled={loading || !url.trim()}
        data-pw='add-source-form-submit'
      >
        {content.buttonLabel}
      </Button>
    </form>
  )
}
