'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { createContext, use, useEffect, useState, type ReactNode } from 'react'
import { AsideAccordion } from '@/components/asides/aside-accordion'
import { RssFeedItemTitle } from '@/components/rss-feed-items/rss-feed-item-title'
import { fetchViewedNews } from '@/lib/api/client/rss-feed-items'
import { hasNavigatorGlobalPrivacyControl } from '@/lib/privacy/global-privacy-control'
import { useTranslations } from '@/lib/i18n/use-translations'
import { RSS_ITEM_PARAM } from '@/lib/rss-item-modal'
import { NEWS_HISTORY_LIMIT, projectNewsHistory, type NewsHistoryItems } from './news-history'

interface HistoryList {
  items: NewsHistoryItems
  signedIn: boolean
}

const History = createContext<HistoryList | null>(null)
const Publish = createContext<((list: HistoryList | null) => void) | null>(null)

// Layouts persist across tabs. The active list page supplies one result to
// both the desktop column and the drawer, and clears it when leaving the list.
export function NewsHistoryProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<HistoryList | null>(null)
  return (
    <Publish value={setList}>
      <History value={list}>{children}</History>
    </Publish>
  )
}

export function PublishNewsHistory({ items }: { items: NewsHistoryItems }) {
  const publish = use(Publish)
  useEffect(() => {
    publish?.({ items, signedIn: true })
    return () => publish?.(null)
  }, [items, publish])
  return null
}

export function SessionNewsHistory() {
  const publish = use(Publish)
  const pathname = usePathname()
  const query = useSearchParams()?.toString()
  useEffect(() => {
    if (!publish || hasNavigatorGlobalPrivacyControl()) return
    const controller = new AbortController()
    async function load() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
      try {
        const { results } = await fetchViewedNews(NEWS_HISTORY_LIMIT, signal)
        if (!signal.aborted && results.length)
          publish?.({ items: projectNewsHistory(results), signedIn: false })
      } catch {
        // Optional history stays absent on a timeout or a denied session read.
      }
    }
    if (document.readyState === 'complete') {
      queueMicrotask(() => {
        if (!controller.signal.aborted) void load()
      })
    } else {
      window.addEventListener('load', load, { once: true, signal: controller.signal })
    }
    return () => {
      controller.abort()
      publish(null)
    }
  }, [pathname, query, publish])
  return null
}

export function NewsHistorySlot() {
  const list = use(History)
  if (!list) return null
  return <NewsHistoryList {...list} />
}

export function NewsHistoryList({ items, signedIn }: HistoryList) {
  const pathname = usePathname()
  const t = useTranslations()
  const params = useSearchParams()
  if (!items.length) return null
  return (
    <AsideAccordion
      title={t('extracted.news.recentlyViewed.heading')}
      data-pw='recently-viewed-news'
    >
      <ul className='space-y-1.5'>
        {items.map(item => {
          const query = new URLSearchParams(params)
          query.delete('rss_item_nav')
          query.set(RSS_ITEM_PARAM, item.id)
          return (
            <li key={item.id}>
              <Link
                href={`${pathname}?${query}`}
                prefetch={false}
                scroll={false}
                className='block min-h-6 text-sm text-primary hover:underline'
              >
                <RssFeedItemTitle
                  title={item.title}
                  detectedLanguage={item.language}
                  className='line-clamp-2'
                />
              </Link>
            </li>
          )
        })}
      </ul>
      {signedIn && (
        <Link
          href='/my/news-items/viewed'
          prefetch={false}
          className='mt-3 inline-flex min-h-6 items-center text-xs text-muted-foreground hover:underline'
        >
          {t('extracted.news.recentlyViewed.viewAll')}
        </Link>
      )}
    </AsideAccordion>
  )
}
