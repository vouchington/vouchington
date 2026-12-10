import type { TransactionQuery } from '@data-stores/psql'
import { postSeedTimestampMs, seedUuid, seedUuidAtTimestamp } from './common.mts'

export const SELECTIVE_TOPIC_ID = seedUuid(1, 'ee')
export const SELECTIVE_IN_WINDOW_COUNT = 4
export const SELECTIVE_OUT_OF_WINDOW_COUNT = 4

const IN_WINDOW_INDEX_START = 910_000
const OUT_OF_WINDOW_INDEX_START = 910_100
const DAY_MS = 24 * 60 * 60 * 1000
const DAYS_BEFORE_WINDOW = 40

/**
 * A few bank-account, pending, topic-linked experiences. Half sit inside the
 * 30-day page and half are older, so a selective plan has matches to read
 * and older rows it must not walk.
 */
export async function seedSelectiveExperienceMatches(
  createdById: string,
  transaction: TransactionQuery,
): Promise<void> {
  const postIds = selectivePostIds()
  await transaction(
    `/* seedSelectiveExperienceMatches:topic */ INSERT INTO topics (
       id, name, slug, created_via, gemini_embedding_2_content_sha256)
     VALUES ($1, 'Selective experience', 'selective-experience-search', 'system',
       decode(repeat('ab', 32), 'hex'))`,
    [SELECTIVE_TOPIC_ID],
  )
  await transaction(
    `/* seedSelectiveExperienceMatches:posts */ INSERT INTO posts (
       id, created_via, post_type, title, created_by_id, approved_at,
       gemini_embedding_2_content_sha256, llm_moderation_content_sha256,
       votes_score_up)
     SELECT id, 'system', 'experience', 'Selective experience', $2, CURRENT_TIMESTAMP,
       decode(repeat('ab', 32), 'hex'), decode(repeat('ab', 32), 'hex'),
       1
     FROM UNNEST($1::uuid[]) AS seed(id)`,
    [postIds, createdById],
  )
  await transaction(
    `/* seedSelectiveExperienceMatches:details */
     WITH inserted AS (
       INSERT INTO experiences (post_id, template_key, outcome)
       SELECT id, 'bank_account', 'pending' FROM UNNEST($1::uuid[]) AS seed(id)
       RETURNING post_id
     )
     INSERT INTO financial_experiences (post_id, credit_score_range)
     SELECT post_id, '800-850' FROM inserted`,
    [postIds],
  )
  await transaction(
    `/* seedSelectiveExperienceMatches:links */ INSERT INTO post_experience_topics (post_id, topic_id)
     SELECT id, $2::uuid FROM UNNEST($1::uuid[]) AS seed(id)`,
    [postIds, SELECTIVE_TOPIC_ID],
  )
}

function selectivePostIds(): string[] {
  const inWindowMs = postSeedTimestampMs(0) - DAY_MS
  const outOfWindowMs = postSeedTimestampMs(0) - DAYS_BEFORE_WINDOW * DAY_MS
  return [
    ...idsAt(inWindowMs, IN_WINDOW_INDEX_START, SELECTIVE_IN_WINDOW_COUNT),
    ...idsAt(outOfWindowMs, OUT_OF_WINDOW_INDEX_START, SELECTIVE_OUT_OF_WINDOW_COUNT),
  ]
}

function idsAt(timestampMs: number, indexStart: number, count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    seedUuidAtTimestamp(timestampMs, indexStart + index),
  )
}
