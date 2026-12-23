import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getPostFeedIds } from '../run-services.mts'
import { heavyFollowUser, runAndCapture } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'

const PAGE = 25
/** Seeded posts are one minute apart, so a one-week window holds this many. */
const WINDOW_POSTS = 7 * 24 * 60
/** Each inspected post also reads its root post. */
const PROBES_PER_POST = 2

const pages = {
  new: { feed_type: 'follow_communities', sort: 'new', time_range: '1w', limit: PAGE },
  hot: { feed_type: 'follow_communities', sort: 'hot', time_range: '1w', limit: PAGE },
} as const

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

  for (const sort of ['new', 'hot'] as const) {
    const id = `post-feed-joined-communities-${sort}`
    const first = await capturePage(transaction, id, sort)
    if (!first?.end_cursor) throw new Error(`${id} must have a continuation`)
    await capturePage(transaction, `${id}-after`, sort, first)
  }
}

type CapturedPage = { ids: string[]; end_cursor: string | null }

async function capturePage(
  transaction: TransactionQuery,
  id: string,
  sort: keyof typeof pages,
  previous?: CapturedPage,
): Promise<CapturedPage | undefined> {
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
        { ...pages[sort], after: previous?.end_cursor ?? undefined },
        new Date(),
        { query: transaction },
      )
      const ids = page.results.map(row => row.id)
      if (!ids.length || ids.some(row => previous?.ids.includes(row)))
        throw new Error(`${id} must return new community posts`)
      captured = { ids, end_cursor: page.page_info.end_cursor }
    },
    `joined-communities-${sort}${previous ? '-after' : ''}`,
    undefined,
    { transaction },
  )
  return captured
}
