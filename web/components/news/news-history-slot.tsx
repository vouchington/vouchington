'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from 'react'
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

type Article = NewsHistoryItems[number]
const OpenArticle = createContext<((article: Article) => void) | null>(null)
const Opened = createContext<NewsHistoryItems>([])

function useListKey() {
  const pathname = usePathname()
  const query = new URLSearchParams(useSearchParams())
  query.delete(RSS_ITEM_PARAM)
  query.delete('rss_item_nav')
  return `${pathname}?${query}`
}

export function OpenedNewsArticle({ article }: { article: Article }) {
  const open = use(OpenArticle)
  useEffect(() => {
    if (!hasNavigatorGlobalPrivacyControl()) open?.(article)
  }, [article, open])
  return null
}

// Layouts persist across tabs. The active list page supplies one result to
// both the desktop column and the drawer, and clears it when leaving the list.
export function NewsHistoryProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<HistoryList | null>(null)
  const key = useListKey()
  const [opened, setOpened] = useState<{ key: string; items: NewsHistoryItems }>({ key, items: [] })
  if (opened.key !== key) setOpened({ key, items: [] })
  const open = useCallback(
    (article: Article) => {
      setOpened(previous => ({
        key,
        items: [article, ...previous.items.filter(item => item.id !== article.id)].slice(
          0,
          NEWS_HISTORY_LIMIT,
        ),
      }))
    },
    [key],
  )
  return (
    <OpenArticle value={open}>
      <Opened value={opened.items}>
        <Publish value={setList}>
          <History value={list}>{children}</History>
        </Publish>
      </Opened>
    </OpenArticle>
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
  const key = useListKey()
  useEffect(() => {
    if (!publish || hasNavigatorGlobalPrivacyControl()) return
    publish({ items: [], signedIn: false })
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
  }, [key, publish])
  return null
}

export function NewsHistorySlot() {
  const list = use(History)
  if (!list) return null
  return <NewsHistoryList {...list} />
}

export function NewsHistoryList({ items: initial, signedIn }: HistoryList) {
  // A slow initial read fills the remaining places behind articles opened meanwhile.
  const opened = use(Opened)
  const items = [
    ...opened,
    ...initial.filter(item => !opened.some(entry => entry.id === item.id)),
  ].slice(0, NEWS_HISTORY_LIMIT)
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
