import { SessionSuspense } from '@/components/shared/session-suspense'
import { getRssFeedItem } from '@/lib/api/server'
import { parseRssItemId } from '@/lib/rss-item-modal'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'
import RssFeedItemFollowContext from './rss-feed-item-follow-context'
import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import { renderRssArticle } from './render-rss-article'
export async function renderItem(
  id: string,
  closeUrl: string,
  communityDiscussionTarget?: NewsCommunityDiscussionTarget,
) {
  const parsedItem = parseRssItemId(id)
  if (!parsedItem) return null
  const [t, response] = await Promise.all([getTranslations(), getRssFeedItem(parsedItem.id)])
  if (!response) return null
  const uiLocale = await getResolvedUiLocale()
  return renderRssArticle({
    response,
    closeUrl,
    communityDiscussionTarget,
    t,
    uiLocale,
    followContext: (
      <SessionSuspense>
        <RssFeedItemFollowContext id={response.rss_feed_item.id} />
      </SessionSuspense>
    ),
  })
}
