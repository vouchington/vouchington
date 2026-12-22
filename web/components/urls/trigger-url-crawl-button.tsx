'use client'

import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { enqueueUrlCrawl, refreshRssFeed } from '@/lib/api/client'

interface TriggerUrlCrawlButtonProps {
  id: string
  urlType: 'rss_feed' | 'referral_link' | 'url'
  rssFeedId: string | null
}

export function TriggerUrlCrawlButton({ id, urlType, rssFeedId }: TriggerUrlCrawlButtonProps) {
  const t = useTranslations()
  const [isCrawling, setIsCrawling] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)

  async function handleCrawl() {
    if (isCrawling) return
    setIsCrawling(true)
    try {
      await enqueueUrlCrawl(id)
      toast.success('Crawl enqueued')
    } catch (err) {
      onError(err, { fallback: t('shared.requestError.crawl') })
    } finally {
      setIsCrawling(false)
    }
  }

  async function handleRssSync() {
    if (isSyncing || !rssFeedId) return
    setIsSyncing(true)
    try {
      await refreshRssFeed(rssFeedId, {})
      toast.success('RSS sync triggered')
    } catch (err) {
      onError(err, { fallback: t('shared.requestError.rssSync') })
    } finally {
      setIsSyncing(false)
    }
  }

  return (
    <div className='flex flex-col gap-2'>
      <Button
        data-pw='trigger-url-crawl-button-crawl'
        type='button'
        loading={isCrawling}
        disabled={isCrawling || isSyncing}
        onClick={handleCrawl}
        className='w-full'
      >
        {isCrawling ? 'Triggering...' : 'Trigger Crawl'}
      </Button>
      {urlType === 'rss_feed' && rssFeedId && (
        <Button
          data-pw='trigger-url-crawl-button-rss-sync'
          type='button'
          variant='secondary'
          loading={isSyncing}
          disabled={isSyncing || isCrawling}
          onClick={handleRssSync}
          className='w-full'
        >
          {isSyncing ? 'Syncing...' : 'Trigger RSS Sync'}
        </Button>
      )}
    </div>
  )
}
