import { read } from '@data-stores/psql'
import { readKeysetPages } from '@data-stores/psql/keyset-pages'
import sql from 'sql-template-strings'
import { getDataRequestLimits } from './work-limits.mts'

type EntityVoteRow = {
  sort_id: string
  entity_type: string
  entity_id: string
  choice: string
  created_at: Date
}

/** Sorts before every ballot, so the first page and a resumed page are one statement. */
const BEFORE_FIRST_VOTE = {
  sort_id: '00000000-0000-0000-0000-000000000000',
  entity_type: '',
  entity_id: '00000000-0000-0000-0000-000000000000',
}

/** The user's ballots on entities, oldest first, holding no connection between pages. */
export async function* streamEntityVotes(userId: string): AsyncGenerator<Record<string, unknown>> {
  const pages = readKeysetPages<EntityVoteRow>({
    batchSize: getDataRequestLimits().batchSize,
    // An export is complete: it has no row cap.
    maxRows: Number.POSITIVE_INFINITY,
    readPage: (after, limit) => readEntityVoteExportPage(userId, after, limit),
  })
  for await (const page of pages) yield* page
}

/**
 * One page across the six entity vote tables. A ballot id is unique only with its target, so the
 * cursor is (sort_id, entity_type, entity_id). Each arm bounds its own read by the cursor's id and
 * the page size.
 *
 * Only post_votes and hostname_votes have a (user_id, id) index. The other four are fenced in
 * materialized CTEs: with the ORDER BY and LIMIT pushed down, the planner can walk the table's id
 * index instead and filter out every other user's ballots. Fenced, a page reads at most this
 * user's remaining ballots in that table.
 */
export async function readEntityVoteExportPage(
  userId: string,
  after: Pick<EntityVoteRow, 'sort_id' | 'entity_type' | 'entity_id'> | undefined,
  limit: number,
): Promise<EntityVoteRow[]> {
  const { sort_id: id, entity_type: type, entity_id: target } = after ?? BEFORE_FIRST_VOTE
  const { rows } = await read<EntityVoteRow>(sql`/* readEntityVoteExportPage */
    -- no-mistakes-disable-next-line postgres-bounded-statements -- A complete export reads all of one user's topic_votes; with no (user_id, id) index a LIMIT here would walk every user's ballots.
    WITH topic_ballots AS MATERIALIZED (
      SELECT id, topic_id, score, created_at FROM topic_votes
      WHERE user_id = ${userId} AND id >= ${id}::uuid
    ),
    -- no-mistakes-disable-next-line postgres-bounded-statements -- A complete export reads all of one user's rss_feed_item_votes; with no (user_id, id) index a LIMIT here would walk every user's ballots.
    rss_feed_item_ballots AS MATERIALIZED (
      SELECT id, rss_feed_item_id, score, created_at FROM rss_feed_item_votes
      WHERE user_id = ${userId} AND id >= ${id}::uuid
    ),
    -- no-mistakes-disable-next-line postgres-bounded-statements -- A complete export reads all of one user's agent_moderation_votes; with no (user_id, id) index a LIMIT here would walk every user's ballots.
    agent_moderation_ballots AS MATERIALIZED (
      SELECT id, agent_moderation_id, score, created_at FROM agent_moderation_votes
      WHERE user_id = ${userId} AND id >= ${id}::uuid
    ),
    -- no-mistakes-disable-next-line postgres-bounded-statements -- A complete export reads all of one user's user_vouch_votes; with no (user_id, id) index a LIMIT here would walk every user's ballots.
    user_vouch_ballots AS MATERIALIZED (
      SELECT id, target_user_id, score, created_at FROM user_vouch_votes
      WHERE user_id = ${userId} AND id >= ${id}::uuid
    )
    SELECT sort_id, entity_type, entity_id, choice, created_at FROM (
    (SELECT pv.id AS sort_id, 'post' AS entity_type, pv.post_id AS entity_id,
      CASE WHEN pv.score IS NULL THEN 'clear'
        WHEN p.post_type = 'topic_recommendation' AND pv.score = 1 THEN 'support'
        WHEN p.post_type = 'topic_recommendation' AND pv.score = -1 THEN 'oppose'
        WHEN p.post_type = 'topic_recommendation' THEN 'clear'
        WHEN pv.score = 2 THEN 'vouch' WHEN pv.score = 1 THEN 'like'
        WHEN pv.score = 0 THEN 'neutral' WHEN pv.score = -1 THEN 'dislike' ELSE 'disavow' END AS choice,
      pv.created_at
    FROM post_votes pv
    JOIN posts p ON p.id = pv.post_id
    WHERE pv.user_id = ${userId} AND pv.id >= ${id}::uuid
      AND (pv.id, 'post', pv.post_id) > (${id}::uuid, ${type}::text, ${target}::uuid)
    ORDER BY pv.id, pv.post_id LIMIT ${limit})
    UNION ALL
    (SELECT id AS sort_id, 'topic' AS entity_type, topic_id AS entity_id, CASE score WHEN 2 THEN 'vouch' WHEN 1 THEN 'like' WHEN 0 THEN 'neutral' WHEN -1 THEN 'dislike' WHEN -2 THEN 'disavow' ELSE 'clear' END AS choice, created_at
    FROM topic_ballots
    WHERE (id, 'topic', topic_id) > (${id}::uuid, ${type}::text, ${target}::uuid)
    ORDER BY id, topic_id LIMIT ${limit})
    UNION ALL
    (SELECT id AS sort_id, 'hostname' AS entity_type, hostname_id AS entity_id, CASE score WHEN 2 THEN 'vouch' WHEN 1 THEN 'like' WHEN 0 THEN 'neutral' WHEN -1 THEN 'dislike' WHEN -2 THEN 'disavow' ELSE 'clear' END AS choice, created_at
    FROM hostname_votes
    WHERE user_id = ${userId} AND id >= ${id}::uuid
      AND (id, 'hostname', hostname_id) > (${id}::uuid, ${type}::text, ${target}::uuid)
    ORDER BY id, hostname_id LIMIT ${limit})
    UNION ALL
    (SELECT id AS sort_id, 'rss_feed_item' AS entity_type, rss_feed_item_id AS entity_id, CASE score WHEN 2 THEN 'vouch' WHEN 1 THEN 'like' WHEN 0 THEN 'neutral' WHEN -1 THEN 'dislike' WHEN -2 THEN 'disavow' ELSE 'clear' END AS choice, created_at
    FROM rss_feed_item_ballots
    WHERE (id, 'rss_feed_item', rss_feed_item_id) > (${id}::uuid, ${type}::text, ${target}::uuid)
    ORDER BY id, rss_feed_item_id LIMIT ${limit})
    UNION ALL
    (SELECT id AS sort_id, 'agent_moderation' AS entity_type, agent_moderation_id AS entity_id, CASE WHEN score IS NULL THEN 'clear' WHEN score = 1 THEN 'accurate' ELSE 'inaccurate' END AS choice, created_at
    FROM agent_moderation_ballots
    WHERE (id, 'agent_moderation', agent_moderation_id) > (${id}::uuid, ${type}::text, ${target}::uuid)
    ORDER BY id, agent_moderation_id LIMIT ${limit})
    UNION ALL
    (SELECT id AS sort_id, 'user_vouch' AS entity_type, target_user_id AS entity_id, CASE score WHEN 2 THEN 'vouch' WHEN 1 THEN 'like' WHEN 0 THEN 'neutral' WHEN -1 THEN 'dislike' WHEN -2 THEN 'disavow' ELSE 'clear' END AS choice, created_at
    FROM user_vouch_ballots
    WHERE (id, 'user_vouch', target_user_id) > (${id}::uuid, ${type}::text, ${target}::uuid)
    ORDER BY id, target_user_id LIMIT ${limit})
    ) votes
    ORDER BY sort_id, entity_type, entity_id
    LIMIT ${limit}
  `)
  return rows
}
