import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { postsWorkMaxValues } from '@services/posts/work-limits'
import { getPostFeedIds } from '../run-services.mts'
import { heavyFollowUser, runAndCapture } from '../run-support.mts'
import { partitionIndexLeaves } from '../partition-index-leaves.mts'
import { registerScenarioContract, type ScenarioPlanContract } from '../plan-expectations.mts'

const PAGE = 25
/** Seeded posts are one minute apart, so a one-week window holds this many. */
const WINDOW_POSTS = 7 * 24 * 60
/** Each inspected post also reads its root post. */
const PROBES_PER_POST = 2

/** Many times the inspected-row cap, so a walk of the whole community would exceed the gate. */
const BUSY_COMMUNITY_POSTS = 5_000
const QUIET_COMMUNITIES = 200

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

  await seedBusyCommunity(transaction)
  await captureAllTimePages(transaction, 'all')
  await joinQuietCommunities(transaction)
  await captureAllTimePages(transaction, 'all-quiet')
}

/** Moves approved posts from outside communities into the viewer's busiest community. */
async function seedBusyCommunity(transaction: TransactionQuery): Promise<void> {
  await transaction(
    `/* seedBusyJoinedCommunity */
     WITH busy AS (
       SELECT member.community_id FROM community_members member
       JOIN community_post_reviews review ON review.community_id = member.community_id
       WHERE member.user_id = $1 AND member.removed_at IS NULL
       GROUP BY member.community_id ORDER BY count(*) DESC LIMIT 1
     ), moved AS (
       UPDATE posts SET community_id = busy.community_id FROM busy
       WHERE posts.id IN (
         SELECT candidate.id FROM posts candidate
         WHERE candidate.community_id IS NULL AND candidate.root_post_id IS NULL
           AND candidate.post_type = 'discussion' AND candidate.deleted_at IS NULL
           AND candidate.approved_at IS NOT NULL
         ORDER BY candidate.id DESC LIMIT $2
       )
       RETURNING posts.id, posts.community_id, posts.created_by_id
     )
     INSERT INTO community_post_reviews
       (community_id, post_id, submitted_by_id, reviewed_at, approved_at)
     SELECT community_id, id, created_by_id, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM moved
     ON CONFLICT DO NOTHING`,
    [heavyFollowUser.id, BUSY_COMMUNITY_POSTS],
  )
  await transaction('/* analyzeBusyJoinedCommunity */ ANALYZE posts, community_post_reviews')
}

async function joinQuietCommunities(transaction: TransactionQuery): Promise<void> {
  await transaction(
    `/* joinQuietCommunities */
     INSERT INTO community_members (community_id, user_id, role)
     SELECT community.id, $1, 'member' FROM communities community
     WHERE community.deleted_at IS NULL AND NOT EXISTS (
       SELECT 1 FROM community_members member
       WHERE member.community_id = community.id AND member.user_id = $1
     )
     ORDER BY community.id LIMIT $2`,
    [heavyFollowUser.id, QUIET_COMMUNITIES],
  )
  await transaction('/* analyzeQuietCommunities */ ANALYZE community_members')
}

/** No time range, so only the walk's own cap bounds the read. */
async function captureAllTimePages(
  transaction: TransactionQuery,
  variant: 'all' | 'all-quiet',
): Promise<void> {
  const joined = variant === 'all' ? 2 : 2 + QUIET_COMMUNITIES
  const contract = {
    expectations: [
      {
        kind: 'maxProcessedRows' as const,
        relation: 'posts',
        // The cap shared by the communities, a page for each, then each returned post and its root.
        max:
          postsWorkMaxValues.feed_inspected_row_cap +
          joined * (PAGE + 1) +
          (PAGE + 1) * (PROBES_PER_POST + 1),
      },
      {
        kind: 'usesIndexes' as const,
        indexes: await partitionIndexLeaves('idx_posts__community_id__id__non_comment'),
        anyOf: true,
      },
    ],
    crossPartition: { posts: 'The feed walks community posts across id ranges.' },
  }
  const first = await capturePage(transaction, 'joined-communities', 'new', undefined, {
    label: `joined-communities-${variant}`,
    contract,
  })
  if (!first?.end_cursor) throw new Error(`joined-communities-${variant} must have a continuation`)
  await capturePage(transaction, 'joined-communities', 'new', first, {
    label: `joined-communities-${variant}-after`,
    contract,
  })
}

type CapturedPage = { ids: string[]; end_cursor: string | null }

async function capturePage(
  transaction: TransactionQuery,
  feed: Feed,
  sort: Sort,
  previous?: CapturedPage,
  allTime?: { label: string; contract: ScenarioPlanContract },
): Promise<CapturedPage | undefined> {
  const label = allTime?.label ?? `${feed}-${sort}${previous ? '-after' : ''}`
  const id = `post-feed-${label}`
  let captured: CapturedPage | undefined
  registerScenarioContract(
    id,
    allTime?.contract ?? {
      expectations: [
        { kind: 'maxProcessedRows', relation: 'posts', max: WINDOW_POSTS * PROBES_PER_POST },
      ],
      crossPartition: { posts: 'The feed walks community posts across id ranges.' },
    },
  )
  await runAndCapture(
    id,
    async () => {
      const page = await getPostFeedIds(
        heavyFollowUser,
        {
          feed_type: feeds[feed],
          sort,
          time_range: allTime ? 'all' : '1w',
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
