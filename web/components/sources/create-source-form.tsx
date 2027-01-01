'use client'

import type { Dismissal } from '@vouchington/react-unsaved-changes'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ImportFailuresList } from '@/components/my/import-export/import-failures-list'
import { ImportProgressBar } from '@/components/my/import-export/import-progress-bar'
import { createSource } from '@/lib/api/client'
import { getSourceImportErrorMessages, waitForSourceImport } from '@/lib/api/client/source-import'
import onError from '@/lib/on-error/on-error'
import { topicHref } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { onSuccess as onSuccessToast } from '@/lib/on-error'
import {
  readContributionQuotaError,
  type ContributionQuotaError,
} from '@/lib/api/contribution-limit-message'
import { ContributionQuotaAlert } from '@/components/shared/contribution-limit-alert'
import { useSourceBatchImport } from './use-source-batch-import'

export function CreateSourceForm({
  dismissal,
  onSuccess,
}: {
  dismissal?: React.RefObject<Dismissal | null>
  onSuccess?: () => void
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { push } = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [quotaError, setQuotaError] = useState<ContributionQuotaError | null>(null)
  const [urls, setUrls] = useState('')
  const batch = useSourceBatchImport()
  const submittingUrls = loading && !batch.progress
  const urlsRef = useRef<HTMLTextAreaElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (loading) return

    const parsedUrls = urls.split('\n').flatMap(u => (u.trim() ? [u.trim()] : []))

    if (parsedUrls.length === 0) return

    setError(null)
    setQuotaError(null)
    batch.reset()
    setLoading(true)

    try {
      if (parsedUrls.length === 1) {
        abortControllerRef.current?.abort()
        const controller = new AbortController()
        abortControllerRef.current = controller
        const result = await createSource({ rss_feed_url: parsedUrls[0]!, follow: true })
        const completion = await waitForSourceImport(result, controller.signal)
        setUrls('')
        setLoading(false)
        onSuccess?.()
        if (completion.topicSlug) {
          push(topicHref({ topic_type: 'rss_feed', slug: completion.topicSlug }))
        } else {
          onSuccessToast(t('extracted.sources.addSourceForm.sourceAddedSuccessfully_1817e3b7'))
        }
      } else {
        abortControllerRef.current?.abort()
        const controller = new AbortController()
        abortControllerRef.current = controller

        const message = await batch.run(parsedUrls, controller.signal, () => setUrls(''))
        if (controller.signal.aborted) return
        setError(message)
        setLoading(false)
      }
    } catch (err) {
      if (abortControllerRef.current?.signal.aborted) return
      const quota = readContributionQuotaError(t, uiLocale, err, 'source')
      if (quota) {
        setQuotaError(quota)
        setLoading(false)
        return
      }
      /* c8 ignore next 2 -- error path requires injecting a submission failure */
      setError(
        onError(err, {
          fallback: t('extracted.sources.createSourceForm.failedToSubmitSource_aaa91562'),
          display: 'inline',
          displayMessageByCode: getSourceImportErrorMessages(t),
        }),
      )
      setLoading(false)
    }
  }

  function handlePutBack() {
    setUrls(current =>
      [current.trim(), ...batch.failures.map(failure => failure.input)].filter(Boolean).join('\n'),
    )
    batch.clearFailures()
    urlsRef.current?.focus()
  }

  return (
    <form
      onSubmit={handleSubmit}
      className='space-y-6'
    >
      {quotaError ? (
        <ContributionQuotaAlert quotaError={quotaError} />
      ) : (
        error && (
          <div
            role='alert'
            className='rounded-md bg-destructive/10 p-3 text-sm text-destructive'
          >
            {error}
          </div>
        )
      )}

      <div className='space-y-2'>
        <Label htmlFor='rss_feed_urls'>
          {t('extracted.sources.createSourceForm.rssFeedUrls_b14b2c75')}
        </Label>
        <UnsavedChangesGuard
          dismissal={dismissal}
          dirty={!submittingUrls && urls !== ''}
        />
        <Textarea
          id='rss_feed_urls'
          ref={urlsRef}
          value={urls}
          onChange={e => {
            setUrls(e.target.value)
            if (quotaError) setQuotaError(null)
          }}
          placeholder={t('extracted.sources.createSourceForm.httpsExampleComFeedXmlHttps_97cf52c2')}
          rows={4}
          // An accepted batch has cleared the field, so the next addresses can be typed while it runs.
          disabled={submittingUrls}
          data-pw='create-source-form-urls'
        />
        <p className='text-xs text-muted-foreground'>
          {t('extracted.sources.createSourceForm.enterOneOrMoreRssOr_b47cb98e')}
        </p>
      </div>

      <Button
        type='submit'
        loading={loading}
        disabled={loading || !urls.trim()}
        data-pw='create-source-form-submit'
      >
        {loading
          ? t('extracted.sources.createSourceForm.submitting_64115d5b')
          : t('extracted.sources.createSourceForm.submitSource_525f8da6')}
      </Button>

      {batch.progress && (
        <div
          className='space-y-2'
          data-pw='create-source-form-progress'
        >
          <ImportProgressBar progress={batch.progress} />
        </div>
      )}
      <ImportFailuresList
        failures={batch.failures}
        onPutBack={handlePutBack}
      />
    </form>
  )
}
