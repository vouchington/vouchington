import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function setUserLanguageDetectionFieldsForTest(
  userId: string,
  detectedLanguage: string,
): Promise<void> {
  await write(sql`/* setUserLanguageDetectionFieldsForTest */
    UPDATE users
    SET
      lingua_rs_detected_language = ${detectedLanguage},
      lingua_rs_content_sha256 = ${Buffer.alloc(32, 1)},
      lingua_rs_input_sha256 = ${Buffer.alloc(32, 2)},
      lingua_rs_results = ${JSON.stringify({ detector: 'test' })},
      lingua_rs_detected_at = NOW()
    WHERE id = ${userId}
  `)
}

export async function setCommunityLanguageDetectionFieldsForTest(
  communityId: string,
): Promise<void> {
  await write(sql`/* setCommunityLanguageDetectionFieldsForTest */
    UPDATE communities
    SET
      lingua_rs_detected_language = 'fr',
      lingua_rs_content_sha256 = ${Buffer.alloc(32, 1)},
      lingua_rs_input_sha256 = ${Buffer.alloc(32, 2)},
      lingua_rs_results = ${JSON.stringify({ detector: 'test' })},
      lingua_rs_detected_at = NOW()
    WHERE id = ${communityId}
  `)
}

const LANGUAGE_TABLES = {
  posts: 'posts',
  communities: 'communities',
  crawls: 'crawls',
  users: 'users',
  topics: 'topics',
  rss_feed_items: 'rss_feed_items',
} as const

export type LanguageDetectionEntityTable = keyof typeof LANGUAGE_TABLES

export type LanguageDetectionStateForTest = {
  lingua_rs_detected_language: string | null
  lingua_rs_input_sha256: Buffer | null
  lingua_rs_detected_at: Date | null
}

export async function getLanguageDetectionStateForTest(
  table: LanguageDetectionEntityTable,
  id: string,
): Promise<LanguageDetectionStateForTest> {
  const query = sql`/* getLanguageDetectionStateForTest */
    SELECT lingua_rs_detected_language, lingua_rs_input_sha256, lingua_rs_detected_at
    FROM `
  query.append(LANGUAGE_TABLES[table])
  query.append(sql` WHERE id = ${id}`)
  const { rows } = await read<LanguageDetectionStateForTest>(query)
  return rows[0]!
}

export async function setRssFeedItemLanguageInputShaForTest(
  itemId: string,
  inputSha256: Buffer,
): Promise<void> {
  await write(sql`/* setRssFeedItemLanguageInputShaForTest */
    UPDATE rss_feed_items
    SET lingua_rs_input_sha256 = ${inputSha256}
    WHERE id = ${itemId}
  `)
}

export type LanguageDetectionResultForTest = LanguageDetectionStateForTest & {
  lingua_rs_content_sha256: Buffer | null
  lingua_rs_results: unknown
}

/** Full persisted output, without widening the existing three-field state contract. */
export async function getLanguageDetectionResultForTest(
  table: LanguageDetectionEntityTable,
  id: string,
): Promise<LanguageDetectionResultForTest> {
  const query = sql`/* getLanguageDetectionResultForTest */
    SELECT lingua_rs_detected_language, lingua_rs_content_sha256, lingua_rs_input_sha256,
      lingua_rs_results, lingua_rs_detected_at FROM `
  query.append(LANGUAGE_TABLES[table])
  query.append(sql` WHERE id = ${id}`)
  const { rows } = await read<LanguageDetectionResultForTest>(query)
  if (!rows[0]) throw new Error('Expected owned language detection fixture')
  return rows[0]
}
