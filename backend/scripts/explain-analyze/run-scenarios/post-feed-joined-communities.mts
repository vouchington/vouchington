import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getPostFeedIds } from '../run-services.mts'
import { heavyFollowUser, runAndCapture } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'

const PAGE = 25
/** Seeded posts are one minute apart, so a one-week window holds this many. */
const WINDOW_POSTS = 7 * 24 * 60
/** Each inspected post also reads its root post. */
const PROBES_PER_POST = 2

/** The Communities feed, and Following, which mixes the same posts with everything else. */
const feeds = {
  'joined-communities': 'follow_communities',
  'following-communities': 'any',
} as const

type Feed = keyof typeof feeds
type Sort = 'new' | 'hot'

/**
 * The seed records community reviews without setting `posts.community_id`. Place every reviewed
 * post in its community, so the viewer's one community holds about a tenth of the community posts.
 */
export async function runPostFeedJoinedCommunityScenarios(): Promise<void> {
  await using transaction = await beginTransaction()
  await transaction(
    `/* seedJoinedCommunityPosts */
     UPDATE posts SET community_id = review.community_id
     FROM community_post_reviews review
     WHERE review.post_id = posts.id AND review.approved_at IS NOT NULL
       AND posts.community_id IS NULL AND posts.root_post_id IS NULL`,
  )
  await transaction('/* analyzeJoinedCommunityPosts */ ANALYZE posts')

  for (const feed of ['joined-communities', 'following-communities'] as const)
    for (const sort of ['new', 'hot'] as const) {
      const first = await capturePage(transaction, feed, sort)
      if (!first?.end_cursor) throw new Error(`${feed}-${sort} must have a continuation`)
      await capturePage(transaction, feed, sort, first)
    }
}

type CapturedPage = { ids: string[]; end_cursor: string | null }

async function capturePage(
  transaction: TransactionQuery,
  feed: Feed,
  sort: Sort,
  previous?: CapturedPage,
): Promise<CapturedPage | undefined> {
  const label = `${feed}-${sort}${previous ? '-after' : ''}`
  const id = `post-feed-${label}`
  let captured: CapturedPage | undefined
  registerScenarioContract(id, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'posts', max: WINDOW_POSTS * PROBES_PER_POST },
    ],
    crossPartition: { posts: 'The feed walks community posts across id ranges.' },
  })
  await runAndCapture(
    id,
    async () => {
      const page = await getPostFeedIds(
        heavyFollowUser,
        {
          feed_type: feeds[feed],
          sort,
          time_range: '1w',
          limit: PAGE,
          after: previous?.end_cursor ?? undefined,
        },
        new Date(),
        { query: transaction },
      )
      const ids = page.results.map(row => row.id)
      if (!ids.length || ids.some(row => previous?.ids.includes(row)))
        throw new Error(`${id} must return new posts`)
      captured = { ids, end_cursor: page.page_info.end_cursor }
    },
    label,
    undefined,
    { transaction },
  )
  return captured
}
