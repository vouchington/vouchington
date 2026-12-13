import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type {
  ContentCreationChannel,
  ContentProvenance,
} from '@voucha/types/entities/content-provenance'

// Service tests write as a signed-in web client unless the channel itself is under test.
export const WEB_PROVENANCE: ContentProvenance = Object.freeze({
  createdVia: 'web',
  oauthClientId: null,
})

const CONTENT_PROVENANCE_TABLES = {
  communities: 'communities',
  community_applications: 'community_applications',
  conversation_messages: 'conversation_messages',
  lists: 'user_lists',
  moderation_appeals: 'moderation_appeals',
  moderation_reports: 'moderation_reports',
  posts: 'posts',
  rss_feeds: 'rss_feeds',
  topics: 'topics',
  user_referral_program_links: 'user_referral_program_links',
  user_rss_feed_import_batches: 'user_rss_feed_import_batches',
} as const

export type ContentProvenanceTable = keyof typeof CONTENT_PROVENANCE_TABLES

export type StoredContentProvenance = {
  createdVia: ContentCreationChannel
  oauthClientId: string | null
}

export async function readTestContentProvenance(
  table: ContentProvenanceTable,
  id: string,
): Promise<StoredContentProvenance | undefined> {
  const query = sql`/* readTestContentProvenance */
    SELECT created_via AS "createdVia", created_via_oauth_client_id AS "oauthClientId"
    FROM `
  query.append(CONTENT_PROVENANCE_TABLES[table])
  query.append(sql` WHERE id = ${id}`)
  const { rows } = await read<StoredContentProvenance>(query)
  return rows[0]
}

export async function readTestReportProvenanceForUser(
  userId: string,
): Promise<StoredContentProvenance | undefined> {
  const { rows } = await read<StoredContentProvenance>(sql`/* readTestReportProvenanceForUser */
    SELECT created_via AS "createdVia", created_via_oauth_client_id AS "oauthClientId"
    FROM moderation_reports WHERE reported_user_id = ${userId}::uuid
    ORDER BY id DESC LIMIT 1`)
  return rows[0]
}
