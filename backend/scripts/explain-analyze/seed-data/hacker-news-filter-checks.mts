import type { QueryExecutor } from '@data-stores/psql/types'
import type { HackerNewsFilterFixture } from './hacker-news-filter.mts'

/** Compare cached flags with the shared card selector and canonical reference facts. */
export async function verifyHackerNewsFilterFixtureTruth(
  query: QueryExecutor,
  f: HackerNewsFilterFixture,
  buildPostUrls: (postId: 'candidate.id') => string,
) {
  const q = (text: string, values?: unknown[]) =>
    query(`/* verifyHackerNewsFilterFixtureTruth */ ${text}`, values)
  let mismatches = 0
  let qualifying = 0
  for (let offset = 0; offset < f.postCount; offset += f.batchSize) {
    const { rows } = await q(
      `SELECT count(*) FILTER(WHERE candidate.has_hacker_news_references
      IS DISTINCT FROM EXISTS(SELECT 1 FROM (${buildPostUrls('candidate.id')}) selected
        JOIN urls source ON source.id=selected.url_id
        JOIN url_hacker_news_totals totals ON totals.url_id=
          COALESCE(source.canonical_url_id,source.id)
        WHERE totals.story_count>0 OR totals.comment_count>0))::int AS mismatches,
      count(*) FILTER(WHERE candidate.has_hacker_news_references)::int AS qualifying
      FROM generate_series($3::int,$3::int+$8::int-1)i
      JOIN posts candidate ON candidate.id=((CASE WHEN i<$4*.2 THEN $5
        WHEN i<$4*.5 THEN $6 ELSE $7 END)||$1||lpad(to_hex(i),6,'0'))::uuid
      WHERE candidate.created_by_id=$2`,
      [
        f.token,
        f.actorId,
        offset,
        f.postCount,
        ...f.postPrefixes,
        Math.min(f.batchSize, f.postCount - offset),
      ],
    )
    mismatches += Number(rows[0]!.mismatches)
    qualifying += Number(rows[0]!.qualifying)
  }
  const { rows } = await q(
    `SELECT count(*) FILTER(WHERE item.has_hacker_news_references
    IS DISTINCT FROM EXISTS(SELECT 1 FROM urls source
      JOIN url_hacker_news_totals totals ON totals.url_id=
        COALESCE(source.canonical_url_id,source.id)
      WHERE source.id=item.url_id AND(totals.story_count>0 OR totals.comment_count>0)))::int AS mismatches,
    count(*) FILTER(WHERE item.has_hacker_news_references)::int AS qualifying
    FROM rss_feed_items item JOIN rss_feed_item_guids ids ON ids.id=item.id
    WHERE ids.url_hostname_id=$1`,
    [f.hostnameId],
  )
  const rss = { mismatches: Number(rows[0]!.mismatches), qualifying: Number(rows[0]!.qualifying) }
  if (mismatches || rss.mismatches)
    throw new Error('Stored HN flags differ from the shared card URL set')
  return { posts: { mismatches, qualifying }, rss }
}

/** Exact owned cleanup, with a finite number of capped deletion statements. */
