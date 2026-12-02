import { read } from '@data-stores/psql'
import type { EntityElectionConfig, ViewBaseElection } from './types.mts'

export async function readElectionById<T extends ViewBaseElection>(
  config: EntityElectionConfig,
  entityId: string,
): Promise<T | null> {
  if (config.entityTable === 'posts' && config.deletedAtFilter) {
    const { rows } = await read<T>(
      `/* getElectionById */
      SELECT 'post_election' AS __entity_type, id, votes_score_net, votes_count_up, votes_count_down
      FROM posts
      WHERE id = $1 AND deleted_at IS NULL`,
      [entityId],
    )
    return rows[0] ?? null
  }
  if (config.entityTable === 'url_hostnames' && !config.deletedAtFilter) {
    const { rows } = await read<T>(
      `/* getElectionById */
      SELECT 'hostname_election' AS __entity_type, id, votes_score_net, votes_count_up, votes_count_down
      FROM url_hostnames
      WHERE id = $1`,
      [entityId],
    )
    return rows[0] ?? null
  }
  if (config.entityTable === 'users' && !config.deletedAtFilter) {
    const { rows } = await read<T>(
      `/* getElectionById */
      SELECT 'user_vouch_election' AS __entity_type, id, votes_score_net, votes_count_up, votes_count_down
      FROM users
      WHERE id = $1`,
      [entityId],
    )
    return rows[0] ?? null
  }
  if (config.entityTable === 'rss_feed_items' && config.deletedAtFilter) {
    const { rows } = await read<T>(
      `/* getElectionById */
      SELECT 'rss_feed_item_election' AS __entity_type, id, votes_score_net, votes_count_up, votes_count_down
      FROM rss_feed_items
      WHERE id = $1 AND deleted_at IS NULL`,
      [entityId],
    )
    return rows[0] ?? null
  }
  throw new Error(`Unsupported election entityTable: ${String(config.entityTable)}`)
}
