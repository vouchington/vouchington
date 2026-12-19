/* eslint-disable react-doctor/prefer-use-effect-event */
'use client'

import { Suspense, type ReactNode, useCallback, useEffect, useRef } from 'react'
import { useRssItemFocus } from './use-rss-item-focus'
import { useRssItemNavigation } from './rss-item-navigation-context'
import { useRssItemUrls } from './use-rss-item-urls'
import { Dialog, DialogContent, DialogDescription } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { MAX_CONSECUTIVE_EMPTY_PAGES } from '@/components/shared/use-consecutive-empty-pages'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useRssItemNav } from '@/lib/rss-item-nav-context'
import { RSS_ITEM_HIDDEN_EVENT } from '@/lib/rss-item-modal'
import { RssFeedItemModalFooter } from './rss-feed-item-modal-footer'
import { RssFeedItemModalHeader } from './rss-feed-item-modal-header'
import { createScrollNavKeyHandler } from './rss-feed-item-modal-shell-keydown'
import {
  useResetModalScrollOnItemChange,
  useScrollCurrentRssItemIntoView,
} from './rss-feed-item-modal-shell-current-item-scroll'

interface RssFeedItemModalShellProps {
  actions?: ReactNode
  children: ReactNode
  closeUrl: string
  currentItemId: string
  detectedLanguage?: string | null
  headerDetails?: ReactNode
  nextUrl?: string | null
  previousUrl?: string | null
  title: string | null
  titleFallback?: ReactNode
  titleUrl?: string
}

export function RssFeedItemModalShell(props: RssFeedItemModalShellProps) {
  return (
    <Suspense fallback={null}>
      <RssFeedItemModalShellContent {...props} />
    </Suspense>
  )
}

function RssFeedItemModalShellContent({
  actions,
  children,
  closeUrl,
  currentItemId,
  detectedLanguage,
  headerDetails,
  nextUrl,
  previousUrl,
  title,
  titleFallback,
  titleUrl,
}: RssFeedItemModalShellProps) {
  const t = useTranslations()
  const { push, error } = useRssItemNavigation()
  const navContext = useRssItemNav()
  const { previousButtonRef, nextButtonRef, pendingFocusDirectionRef } =
    useRssItemFocus(currentItemId)
  const pendingAdvanceRef = useRef<{
    itemId: string
    cursor: string | null
    resetKey: symbol | undefined
    pages: number
  } | null>(null)
  const prevLoadingMoreRef = useRef(false)
  const { effectivePreviousUrl, effectiveNextUrl } = useRssItemUrls(
    currentItemId,
    previousUrl,
    nextUrl,
  )
  const atEnd = navContext?.orderedItemIds.at(-1) === currentItemId
  useScrollCurrentRssItemIntoView(currentItemId)
  const viewportRef = useResetModalScrollOnItemChange(currentItemId)
  const navigatePrevious = useCallback(() => {
    if (!effectivePreviousUrl) return false
    pendingAdvanceRef.current = null
    pendingFocusDirectionRef.current = 'previous'
    previousButtonRef.current?.focus()
    push(effectivePreviousUrl)
    return true
  }, [effectivePreviousUrl, push, pendingFocusDirectionRef, previousButtonRef])

  const navigateNext = useCallback(() => {
    if (effectiveNextUrl) {
      pendingAdvanceRef.current = null
      pendingFocusDirectionRef.current = 'next'
      nextButtonRef.current?.focus()
      push(effectiveNextUrl)
      return true
    }
    if (pendingAdvanceRef.current) return true
    if (navContext?.hasNextPage && atEnd) {
      pendingAdvanceRef.current = {
        itemId: currentItemId,
        cursor: navContext.endCursor ?? null,
        resetKey: navContext.resetKey,
        pages: 1,
      }
      void navContext.loadMore()
      return true
    }
    return false
  }, [
    effectiveNextUrl,
    push,
    navContext,
    atEnd,
    currentItemId,
    pendingFocusDirectionRef,
    nextButtonRef,
  ])
  const navigateClose = useCallback(() => {
    pendingAdvanceRef.current = null
    push(closeUrl)
  }, [closeUrl, push])
  useEffect(() => {
    const wasLoading = prevLoadingMoreRef.current
    prevLoadingMoreRef.current = !!navContext?.loadingMore
    const pending = pendingAdvanceRef.current
    if (!pending) return
    if (pending.itemId !== currentItemId || pending.resetKey !== navContext?.resetKey)
      pendingAdvanceRef.current = null
    else if (effectiveNextUrl) navigateNext()
    else if (!navContext?.hasNextPage || !atEnd) pendingAdvanceRef.current = null
    else if (!navContext.loadingMore) {
      const cursor = navContext.endCursor
      const advancedCursor = cursor && cursor !== pending.cursor
      if (advancedCursor && pending.pages < MAX_CONSECUTIVE_EMPTY_PAGES) {
        pendingAdvanceRef.current = { ...pending, cursor, pages: pending.pages + 1 }
        void navContext.loadMore()
      } else if (wasLoading || advancedCursor) pendingAdvanceRef.current = null
    }
  }, [atEnd, currentItemId, effectiveNextUrl, navContext, navigateNext])
  useEffect(() => {
    const onKeyDown = createScrollNavKeyHandler({ navigatePrevious, navigateNext })
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigatePrevious, navigateNext])
  useEffect(() => {
    function onItemHidden(event: Event) {
      if (!(event instanceof CustomEvent) || typeof event.detail?.id !== 'string') return
      if (event.detail.id !== currentItemId) return
      if (!effectiveNextUrl || !navigateNext()) navigateClose()
    }
    window.addEventListener(RSS_ITEM_HIDDEN_EVENT, onItemHidden)
    return () => window.removeEventListener(RSS_ITEM_HIDDEN_EVENT, onItemHidden)
  }, [currentItemId, effectiveNextUrl, navigateNext, navigateClose])
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) navigateClose()
      }}
    >
      <DialogContent
        className='grid max-h-[85vh] w-[calc(100vw-1rem)] max-w-4xl min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden p-3 sm:w-[calc(100vw-2rem)] sm:p-4'
        data-pw='rss-feed-item-modal'
      >
        <DialogDescription className='sr-only'>
          {t('extracted.rssFeedItems.rssFeedItemModalHeader.rssItemDetail_110656e4')}
        </DialogDescription>
        <RssFeedItemModalHeader
          detectedLanguage={detectedLanguage}
          headerDetails={headerDetails}
          title={title}
          titleFallback={titleFallback}
          titleUrl={titleUrl}
        />
        <ScrollArea
          className='min-h-0 min-w-0'
          viewportRef={viewportRef}
        >
          {children}
        </ScrollArea>
        <div>
          {error && (
            <p
              role='alert'
              className='text-destructive'
            >
              {error}
            </p>
          )}
          <RssFeedItemModalFooter
            actions={actions}
            canNavigateNext={!!(effectiveNextUrl || (atEnd && navContext?.hasNextPage))}
            canNavigatePrevious={!!effectivePreviousUrl}
            navigateNext={navigateNext}
            navigatePrevious={navigatePrevious}
            nextButtonRef={nextButtonRef}
            previousButtonRef={previousButtonRef}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
