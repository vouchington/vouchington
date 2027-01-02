import { getPostHackerNewsSummaries } from '@services/urls/hacker-news-sidecars'
import { indexById } from '@modules/utils'
import { electionVotesMapToRecord } from '@modules/utils/collections'
import { getPostElectionVotesByUser } from '@services/elections-votes/post'
import { maybeSanitizeElections } from '@services/elections-votes/shared/sanitize-election'
import {
  getPostByAnyCachedBatch,
  getPostElectionByIdCachedBatch,
  getPostMetricsByAnyCachedBatch,
} from '@services/entity-fetch'
import { labelAndMaskPosts } from '@services/content-provenance'
import { attachExperienceSeriesPreviews } from '@services/posts/experience-series-read'
import { getPostCommunitiesRecord } from '@services/communities/post-communities-record'
import { getUrlEmbedsByUrlIds } from '@services/rss-feed-items/get-url-embed'
import { isAdminUser } from '@services/users'
import type { PrivateUser } from '@services/users/types'

export function postFeedResponse(currentUser: PrivateUser | null, postIds: string[]) {
  // Use streaming pattern: pass promises directly to allow independent streaming.
  const rawPostsPromise = getPostByAnyCachedBatch(postIds)
  const postsPromise = rawPostsPromise.then(posts => labelAndMaskPosts(posts, currentUser))
  const postsWithPreviews = postsPromise.then(posts =>
    attachExperienceSeriesPreviews(currentUser, posts),
  )
  const electionsPromise = getPostElectionByIdCachedBatch(postIds).then(indexById)

  const election_votes = postsPromise.then(async posts => {
    const filteredPostIds = posts.flatMap(p => (p != null ? [p.id] : []))

    if (!currentUser || filteredPostIds.length === 0) return undefined

    const votes = await getPostElectionVotesByUser(currentUser.id, filteredPostIds)
    const votesMap = new Map(votes.map(vote => [vote.entity_id, vote]))
    const record = electionVotesMapToRecord(votesMap)
    return Object.keys(record).length > 0 ? record : undefined
  })

  return {
    election_votes,
    posts: postsWithPreviews.then(indexById),
    posts_metrics: getPostMetricsByAnyCachedBatch(postIds).then(indexById),
    communities: rawPostsPromise.then(posts => getPostCommunitiesRecord(posts)),
    post_hacker_news_references: getPostHackerNewsSummaries(postIds),
    post_link_embeds: rawPostsPromise.then(async posts => {
      const urlIds = [
        ...new Set(posts.flatMap(p => (p?.post_type === 'link' && p.url_id ? [p.url_id] : []))),
      ]
      if (urlIds.length === 0) return undefined
      const embedsByUrlId = await getUrlEmbedsByUrlIds(
        urlIds,
        {},
        isAdminUser(currentUser) ? 'administrator' : 'public',
      )
      const record: Record<string, unknown> = {}
      for (const post of posts) {
        if (post?.post_type === 'link' && post.url_id && embedsByUrlId[post.url_id]) {
          record[post.id] = embedsByUrlId[post.url_id]
        }
      }
      return Object.keys(record).length > 0 ? record : undefined
    }),
    post_elections: electionsPromise.then(elections =>
      maybeSanitizeElections(currentUser, elections),
    ),
  }
}
