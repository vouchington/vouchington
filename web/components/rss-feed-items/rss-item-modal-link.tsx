'use client'

import type { ComponentProps, MouseEvent } from 'react'
import Link from 'next/link'
import { isPlainPrimaryClick } from '@/lib/navigation/scroll-preservation'
import { useRssItemNav } from '@/lib/rss-item-nav-context'

function preloadArticle() {
  void import('./stepped-rss-article')
}

/**
 * Opens an article in the modal. When the list holds the article, only the address changes and the
 * modal reads the list. Otherwise this is a normal link and the server loads the article.
 */
export function RssItemModalLink({
  itemId,
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, 'href' | 'scroll' | 'prefetch' | 'onClick'> & {
  itemId: string
  href: string
}) {
  const nav = useRssItemNav()
  function openFromList(event: MouseEvent<HTMLAnchorElement>) {
    if (!isPlainPrimaryClick(event) || !nav?.getArticle?.(itemId)) return
    event.preventDefault()
    window.history.pushState(null, '', href)
  }
  return (
    <Link
      {...props}
      href={href}
      scroll={false}
      prefetch={false}
      onClick={openFromList}
      onPointerEnter={preloadArticle}
      onFocus={preloadArticle}
    />
  )
}
