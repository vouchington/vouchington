'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ManageSourceRssFeed } from './manage-source-model'
import { useTranslations } from '@/lib/i18n/use-translations'

export function SourceSection({
  onSubmit,
  rssFeed,
  saving,
  busy = false,
}: {
  onSubmit: (e: React.SubmitEvent<HTMLFormElement>) => Promise<boolean>
  rssFeed: ManageSourceRssFeed | null
  saving: boolean
  busy?: boolean
}) {
  const t = useTranslations()
  return (
    <section className='bg-card p-6 shadow-sm dark:shadow-none sm:rounded-lg'>
      {rssFeed ? (
        <h2
          className='mb-4 text-xl font-semibold text-foreground'
          data-pw='update-source-heading'
        >
          {t('extracted.manageSource.sourceSection.updateSource_d413c6b0')}
        </h2>
      ) : (
        <h2
          className='mb-4 text-xl font-semibold text-foreground'
          data-pw='source-heading'
        >
          {t('extracted.manageSource.sourceSection.source_0e570ca6')}
        </h2>
      )}
      {rssFeed ? (
        <SourceForm
          key={rssFeed.id}
          onSubmit={onSubmit}
          rssFeed={rssFeed}
          saving={saving}
          busy={busy}
        />
      ) : (
        <p className='text-sm text-muted-foreground'>
          {t('extracted.manageSource.sourceSection.noRssFeedLinkedToThis_4bd6faed')}{' '}
          <Link
            href='/sources'
            prefetch={false}
            className='text-primary underline'
          >
            /sources
          </Link>
          .
        </p>
      )}
    </section>
  )
}

function SourceForm({
  onSubmit,
  rssFeed,
  saving,
  busy,
}: {
  onSubmit: (e: React.SubmitEvent<HTMLFormElement>) => Promise<boolean>
  rssFeed: ManageSourceRssFeed
  saving: boolean
  busy: boolean
}) {
  const t = useTranslations()
  const title = useServerDraft(rssFeed.title ?? '', saving)
  const url = useServerDraft(rssFeed.rss_feed_url?.url ?? '', saving)
  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    // The server may store a value differently (it trims the title), so saved drafts are dropped.
    if (!(await onSubmit(e))) return
    title.dropSubmitted()
    url.dropSubmitted()
  }
  return (
    // ast-grep-ignore: web-form-locks-fields-while-saving -- useServerDraft keeps what is typed while the save runs
    <form
      onSubmit={handleSubmit}
      className='space-y-4'
    >
      <div>
        <Label htmlFor='title'>{t('extracted.manageSource.sourceSection.title_7e8cd205')}</Label>
        <Input
          type='text'
          id='title'
          name='title'
          data-pw='source-title-input'
          value={title.value}
          onChange={e => title.setDraft(e.target.value)}
          placeholder={t(
            'extracted.manageSource.sourceSection.autoDetectedFromFeedIfLeft_ec122285',
          )}
          className='mt-1'
        />
        <p className='mt-1 text-xs text-muted-foreground'>
          {t('extracted.manageSource.sourceSection.optionalLeaveBlankToAutoDetect_dffc3fb5')}
        </p>
      </div>
      <div>
        <Label htmlFor='rss_feed_url'>
          {t('extracted.manageSource.sourceSection.sourceUrl_1adf66b3')}
        </Label>
        <Input
          type='url'
          id='rss_feed_url'
          name='rss_feed_url'
          data-pw='source-url-input'
          value={url.value}
          onChange={e => url.setDraft(e.target.value)}
          required
          placeholder={t('extracted.manageSource.sourceSection.httpsExampleComFeedXml_7a775db7')}
          className='mt-1'
        />
      </div>
      <Button
        type='submit'
        data-pw='update-source-submit'
        loading={saving}
        disabled={saving || busy}
      >
        {saving
          ? t('extracted.manageSource.sourceSection.saving_dc85af8f')
          : t('extracted.manageSource.sourceSection.updateSource_d413c6b0')}
      </Button>
    </form>
  )
}

// A field follows the server's value until the admin types something else.
function useServerDraft(serverValue: string, saving: boolean) {
  const [draft, setDraft] = useState<string | null>(null)
  // A running save may change the server's value, so a return to the old one is still an edit.
  if (!saving && draft === serverValue) setDraft(null)
  return {
    value: draft ?? serverValue,
    setDraft,
    // Anything typed while the save was in flight stays.
    dropSubmitted: () => setDraft(current => (current === draft ? null : current)),
  }
}
