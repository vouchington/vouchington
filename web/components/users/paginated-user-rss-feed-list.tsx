'use client'

import { RelationPages, type RelationListProps } from './relation-pages'
import { RelationRow } from './relation-row'
import type { RssFeedsListResponseBody } from '@/types/api-responses'
import { mergeRecords } from '@ts-shared/utils/collections'
import { RssFeedListItem } from '@/components/sources/rss-feed-list-item'

export function PaginatedUserRssFeedList({
  relationAction,
  refreshOnUnfollow = false,
  ...props
}: RelationListProps<RssFeedsListResponseBody> & { refreshOnUnfollow?: boolean }) {
  return (
    <RelationPages {...props}>
      {(results, remove, pages) => {
        const bookmarks = mergeRecords(pages, page => page.bookmarks ?? {})
        const topicElections = mergeRecords(pages, page => page.topic_elections)
        const hostnameElections = mergeRecords(pages, page => page.hostname_elections)
        const electionVotes = mergeRecords(pages, page => page.election_votes ?? {})
        return (
          <div className='space-y-4'>
            {results.map(feed => (
              <RelationRow
                key={feed.id}
                id={feed.id}
              >
                <RssFeedListItem
                  feed={feed}
                  action={
                    relationAction
                      ? { kind: 'relation', config: relationAction, onRemoved: remove }
                      : { kind: 'follow' }
                  }
                  isFollowing={bookmarks[feed.id]?.follow === true}
                  isFollowingTopic={bookmarks[feed.topic.id]?.follow === true}
                  hostnameElection={
                    feed.hostname?.id ? hostnameElections[feed.hostname.id] : undefined
                  }
                  topicElection={topicElections[feed.topic.id]}
                  electionVoteChoice={
                    electionVotes[feed.topic.id]?.choice as
                      | import('@/lib/api/client/elections').SentimentChoice
                      | undefined
                  }
                  refreshOnUnfollow={refreshOnUnfollow}
                />
              </RelationRow>
            ))}
          </div>
        )
      }}
    </RelationPages>
  )
}
