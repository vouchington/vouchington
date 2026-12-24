import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { postsWorkConfig } from '@services/posts/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { getPostFeedIds } from '../run-services.mts'
import { heavyFollowUser, runAndCapture } from '../run-support.mts'
import { partitionIndexLeaves } from '../partition-index-leaves.mts'
import { registerScenarioContract, type ScenarioPlanContract } from '../plan-expectations.mts'

const PAGE = 25
/** Seeded posts are one minute apart, so a one-week window holds this many. */
const WINDOW_POSTS = 7 * 24 * 60
/** Each inspected post also reads its root post. */
const PROBES_PER_POST = 2

/**
 * Several times below the viewer's busiest community, so a walk of that whole community exceeds the
 * gate. Seeding past the real cap instead leaves dead rows in every `posts` index, which slowed a
 * later scenario's VACUUM past its statement timeout.
 */
const LOWERED_INSPECTED_ROW_CAP = 100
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
 * post in its community, so the busier of the viewer's two communities holds about a tenth of the
 * community posts.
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

  await postsWorkConfig.waitForInitialization()
  const restore = overrideDynamicConfigFieldsForTest(postsWorkConfig, {
    feed_inspected_row_cap: LOWERED_INSPECTED_ROW_CAP,
  })
  try {
    await captureAllTimePages(transaction, 'all')
    await joinQuietCommunities(transaction)
    await captureAllTimePages(transaction, 'all-quiet')
  } finally {
    restore()
  }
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
  const quiet = variant === 'all' ? 0 : QUIET_COMMUNITIES
  const contract = {
    expectations: [
      {
        kind: 'maxProcessedRows' as const,
        relation: 'posts',
        // The shared cap, a page for each of the viewer's own two communities, about one post for
        // each quiet one, then each returned post and its root.
        max:
          LOWERED_INSPECTED_ROW_CAP + 2 * (PAGE + 1) + quiet + (PAGE + 1) * (PROBES_PER_POST + 1),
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
