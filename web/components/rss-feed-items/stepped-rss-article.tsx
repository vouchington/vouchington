'use client'

import { type ReactNode, useEffect, useEffectEvent, useState } from 'react'
import { fetchRssFeedItemFollowContext } from '@/lib/api/client/rss-feed-items'
import { useAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import onError from '@/lib/on-error'
import type {
  EntityFollowContextResponseBody,
  RssFeedItemResponseBody,
} from '@/types/api-responses'
import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import { renderFollowContext } from './render-follow-context'
import { renderRssArticle } from './render-rss-article'

function SteppedFollowContext({ id }: { id: string }) {
  const { isAuthenticated } = useAuth()
  const t = useTranslations()
  const [context, setContext] = useState<EntityFollowContextResponseBody | null>(null)
  const reportFailure = useEffectEvent((err: unknown) => {
    onError(err, {
      fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
    })
  })
  useEffect(() => {
    if (!isAuthenticated) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    void fetchRssFeedItemFollowContext(id, signal)
      .then(result => {
        if (!signal.aborted) setContext(result)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) reportFailure(err)
      })
    return () => controller.abort()
  }, [id, isAuthenticated])
  return isAuthenticated ? renderFollowContext(context, t) : null
}

export function RssArticle(props: {
  initialFollowContext?: ReactNode
  response: RssFeedItemResponseBody
  closeUrl: string
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}) {
  const id = props.response.rss_feed_item.id
  return renderRssArticle({
    ...props,
    t: useTranslations(),
    uiLocale: useUiLocale(),
    followContext:
      props.initialFollowContext !== undefined ? (
        props.initialFollowContext
      ) : (
        <SteppedFollowContext
          key={id}
          id={id}
        />
      ),
  })
}
