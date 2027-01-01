'use client'

import type { MediaListing } from '@/lib/view-models/media-listing'
import type { NewsCommunityDiscussionTarget } from './community-discussion-types'
import { InlineArticle } from './inline-article'
import { NewsItemActions } from './news-item-actions'
import { InlineStorySources } from './inline-story-sources'
import { reportedNoteOf } from '@/components/shared/reported-note'

export function InlineNewsItem({
  hiddenItemIds,
  page,
  result,
  marked,
  observeEnd,
  communityDiscussionTarget,
}: {
  hiddenItemIds?: ReadonlySet<string>
  page: MediaListing
  result: MediaListing['results'][number]
  marked: boolean
  observeEnd: (id: string, element: Element) => () => void
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}) {
  const id = result.entity_id ?? result.id
  const item = page.rss_feed_items[id]!
  const bookmarks = page.bookmarks?.[id]
  const relatedPosts = (page.related_posts_by_url_id?.[item.url.id] ?? []).flatMap(postId => {
    const post = page.posts?.[postId]
    return post ? [post] : []
  })

  return (
    <InlineArticle
      item={item}
      initialRead={bookmarks?.read === true}
      marked={marked}
      observeEnd={observeEnd}
      contentHtml={page.rss_feed_item_content_html?.[id]}
      thumbnailUrl={page.rss_feed_item_thumbnail_url?.[id]}
      embed={page.rss_feed_item_embeds?.[id]}
      sharedByUser={result.shared_by_id ? page.users?.[result.shared_by_id] : undefined}
      sharedAt={result.shared_at}
      shareNote={reportedNoteOf(result)}
      actions={readAction => (
        <NewsItemActions
          item={item}
          election={page.rss_feed_item_elections[id]}
          electionVote={page.election_votes?.[id]}
          relatedPosts={relatedPosts}
          viewerBookmarks={bookmarks}
          communityDiscussionTarget={communityDiscussionTarget}
          communityDiscussionUrls={[{ id: item.url.id, url: item.url.url }]}
          readAction={readAction}
        />
      )}
    >
      <InlineStorySources
        key={result.story_id ?? id}
        storyId={result.story_id}
        primaryItemId={id}
        hiddenItemIds={hiddenItemIds}
        preview={
          result.story_id && result.delivery_type !== 'share'
            ? page.story_member_pages?.[result.story_id]
            : undefined
        }
        initialItems={page.rss_feed_items}
        initialBookmarks={page.bookmarks}
      />
    </InlineArticle>
  )
}
