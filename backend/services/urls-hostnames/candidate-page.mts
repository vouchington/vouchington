import { read } from '@data-stores/psql'
import { buildPageInfo } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import type { ViewHostname } from './types.mts'

export async function readHostnameCandidatePage(
  limit: number,
  cursor: { name: string; id: string } | undefined,
): Promise<{ results: ViewHostname[]; page_info: PageInfo }> {
  const seek = cursor ? ' AND (hostname > $1 OR (hostname = $1 AND id > $2))' : ''
  const pageValues = cursor ? [cursor.name, cursor.id, limit + 1] : [limit + 1]
  const { rows } = await read(
    `/* readHostnameCandidatePage */
    WITH candidate_hostnames AS MATERIALIZED (
      SELECT id, hostname, votes_score_sort AS cursor_score FROM url_hostnames
      WHERE is_blocked${seek}
      ORDER BY hostname ASC, id ASC
      LIMIT ${cursor ? '$3' : '$1'}
    )
    SELECT hydrated.*, candidate.cursor_score FROM candidate_hostnames candidate
    JOIN LATERAL (
      SELECT * FROM view_url_hostnames WHERE id = candidate.id LIMIT 1
    ) hydrated ON true
    ORDER BY candidate.hostname ASC, candidate.id ASC`,
    pageValues,
  )

  const all = rows as (ViewHostname & { cursor_score: number })[]
  const results = all.slice(0, limit)
  return {
    results: results.map(({ cursor_score: _cursorScore, ...hostname }) => hostname),
    page_info: buildPageInfo(results, {
      hasNextPage: all.length > limit,
      getCursor: h => ({ name: h.hostname, id: h.id }),
    }),
  }
}
