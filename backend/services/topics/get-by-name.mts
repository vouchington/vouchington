import { read } from '@data-stores/psql'
import type { Topic } from './types.mts'
import sql from 'sql-template-strings'

export async function isTopicKeyReserved(key: 'slug' | 'name', value: string): Promise<boolean> {
  const lookup = sql`/* isTopicKeyReserved */ SELECT 1
    -- no-mistakes-disable-next-line postgres-required-predicates: filtering deleted or merged rows would advertise keys that the global unique indexes idx_topics__slug and idx_topics__name still reject.
    FROM topics WHERE `
  lookup.append(
    key === 'slug'
      ? sql`slug = ${value.toLowerCase().trim()}`
      : sql`LOWER(name) = LOWER(${value.trim()})`,
  )
  lookup.append(sql` LIMIT 1`)
  const { rows } = await read(lookup)
  return rows.length > 0
}

/**
 * Case-insensitive lookup of an ACTIVE topic by name (deleted/merged excluded), so the
 * availability conflict only links to a topic page that actually exists. Use
 * `isTopicKeyReserved` separately to detect names reserved by deleted/merged topics.
 */
export async function getTopicByName(
  name: string,
): Promise<Pick<Topic, 'id' | 'name' | 'slug' | 'topic_type'> | null> {
  const { rows } = await read<Pick<Topic, 'id' | 'name' | 'slug' | 'topic_type'>>(
    `/* getTopicByName */
    SELECT id, name, slug, topic_type
    FROM topics
    WHERE LOWER(name) = LOWER($1)
      AND deleted_at IS NULL
      AND merged_into_topic_id IS NULL
    LIMIT 1`,
    [name.trim()],
  )
  return rows[0] ?? null
}
