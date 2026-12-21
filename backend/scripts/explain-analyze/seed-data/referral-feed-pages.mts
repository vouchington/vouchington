import type { TransactionQuery } from '@data-stores/psql'
import { seedUuid, seedUuidAtTimestamp } from './common.mts'

const BASE = Date.UTC(1971, 5, 1)
const COUNT = 1001
const LONG_HISTORY_COUNT = 10_000
export const DENSE_START = COUNT + LONG_HISTORY_COUNT
export const OLDER_START = DENSE_START + 2 * LONG_HISTORY_COUNT
const hostnameId = seedUuidAtTimestamp(BASE, 400_000)
const urlId = seedUuidAtTimestamp(BASE, 400_001)
const topicId = (index: number) => seedUuidAtTimestamp(BASE, 300_000 + index)
export const referralFeedPageId = (index: number) =>
  seedUuidAtTimestamp(BASE + COUNT - index, 200_000 + index)
export const REFERRAL_FEED_PAGE_START = seedUuidAtTimestamp(BASE + COUNT + 1, 0)

/** In descending ID order, three sparse matches precede an unrelated gap and two prolific owners. */
export async function seedReferralFeedPages(
  transaction: TransactionQuery,
  history: 'sparse' | 'dense' | 'unrelated' | 'rejected' | 'viewer' | 'older' = 'sparse',
): Promise<void> {
  await transaction(
    `/* seedReferralFeedPageHostname */ INSERT INTO url_hostnames (id, hostname)
    VALUES ($1, 'referral-feed-window.explain.test') ON CONFLICT (id) DO NOTHING`,
    [hostnameId],
  )
  await transaction(
    `/* seedReferralFeedPageUrl */ INSERT INTO urls
    (id, url, hostname_id, pathname, search_params)
    VALUES ($1, 'https://referral-feed-window.explain.test/link', $2, '/link', '{}'::jsonb)
    ON CONFLICT (id) DO NOTHING`,
    [urlId, hostnameId],
  )
  if (history === 'viewer') {
    await transaction(
      `/* seedReferralFeedViewerMute */ INSERT INTO relation__user__mute__url_hostname
       (subject_id, object_id, created_by_id) VALUES ($1, $2, $1)`,
      [seedUuid(1, '01'), hostnameId],
    )
  }
  const start = {
    sparse: 0,
    dense: DENSE_START,
    unrelated: COUNT,
    viewer: DENSE_START + LONG_HISTORY_COUNT,
    rejected: DENSE_START + LONG_HISTORY_COUNT,
    older: OLDER_START,
  }[history]
  const length = history === 'older' ? 26 : history === 'sparse' ? COUNT : LONG_HISTORY_COUNT
  const rows = Array.from({ length }, (_, offset) => {
    const index = start + offset
    const sparseOwner = [0, 40, 1000].includes(index) ? 2 : 19999
    const owner =
      history === 'dense'
        ? 2 + (offset % 2)
        : history === 'rejected' || history === 'older' || history === 'viewer'
          ? 2
          : sparseOwner
    return {
      id: referralFeedPageId(index),
      topic_id: topicId(index),
      user_id: seedUuid(owner, '01'),
    }
  })
  await transaction(
    `/* seedReferralFeedPageTopics */ INSERT INTO topics
    (id, topic_type, name, slug, created_via, gemini_embedding_2_content_sha256)
    SELECT topic_id, 'referral_program', 'Referral walk ' || topic_id,
      'referral-walk-' || topic_id, 'system', decode(repeat('c4', 32), 'hex')
    FROM jsonb_to_recordset($1::jsonb) AS input(topic_id uuid)
    ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(rows)],
  )
  await transaction(
    `/* seedReferralFeedPagePrograms */ INSERT INTO referral_program_topics
    (topic_id, enabled_at)
    SELECT id, CASE WHEN $3 OR ($2 AND n % 3 = 1) THEN NULL ELSE CURRENT_TIMESTAMP END
    FROM unnest($1::uuid[]) WITH ORDINALITY AS input(id,n)
    ON CONFLICT (topic_id) DO NOTHING`,
    [rows.map(row => row.topic_id), history === 'dense', history === 'rejected'],
  )
  await transaction(
    `/* seedReferralFeedPageLinks */ INSERT INTO user_referral_program_links
    (id, user_id, referral_program_topic_id, url_id, activated_at, created_via)
    SELECT id, user_id, topic_id, $2, CURRENT_TIMESTAMP, 'system'
    FROM jsonb_to_recordset($1::jsonb) AS input(id uuid, user_id uuid, topic_id uuid)
    ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(rows), urlId],
  )
  await transaction(`/* seedReferralFeedPagesAnalyze */ ANALYZE user_referral_program_links,
    referral_program_topics, topics, urls, url_hostnames`)
}
