import { write } from '@data-stores/psql'
import { FEED_URL_COUNT, postSeedTimestampMs, seedUuid } from './common.mts'

export const URL_VOUCH_SEED_COUNT = 20_000
const MINUTES_APART = 5
const DAY_MS = 24 * 60 * 60 * 1000
const PROLIFIC_VOUCHES_PER_DAY = 10
/** Older than every community and following window, so only the scenarios that name them read them. */
const LONG_AGO_DAYS = 800

/** A page that all 2,000 members vouched for. */
export const popularUrlId = seedUuid(3, '03')
/** A member who vouched every day until every seeded page was vouched for. */
export const prolificVoucherId = seedUuid(1_999, '01')

/** Vouches by 2,000 members over about ten weeks, so the community window keeps part of them. */
export async function seedUrlVouches(): Promise<void> {
  console.log(`Seeding ${URL_VOUCH_SEED_COUNT} URL vouches...`)
  const batch = 1_000
  for (let offset = 0; offset < URL_VOUCH_SEED_COUNT; offset += batch) {
    const indexes = Array.from({ length: batch }, (_, i) => offset + i)
    await write(
      `/* seedExplainData */ INSERT INTO relation__user__vouch__url
         (subject_id, object_id, created_by_id, created_at)
       SELECT user_id, url_id, user_id, at
       FROM UNNEST($1::uuid[], $2::uuid[], $3::timestamptz[]) AS s(user_id, url_id, at)
       ON CONFLICT DO NOTHING`,
      [
        indexes.map(index => seedUuid(index % 2_000, '01')),
        indexes.map(index => seedUuid((index * 7) % FEED_URL_COUNT, '03')),
        indexes.map(index => new Date(postSeedTimestampMs(index * MINUTES_APART))),
      ],
    )
  }
  const longAgo = postSeedTimestampMs(0) - LONG_AGO_DAYS * DAY_MS
  await write(
    `/* seedExplainData */ INSERT INTO relation__user__vouch__url
       (subject_id, object_id, created_by_id, created_at)
     SELECT user_id, $2::uuid, user_id, $3::timestamptz FROM UNNEST($1::uuid[]) AS s(user_id)
     ON CONFLICT DO NOTHING`,
    [
      Array.from({ length: 2_000 }, (_, index) => seedUuid(index, '01')),
      popularUrlId,
      new Date(longAgo),
    ],
  )
  const urlIndexes = Array.from({ length: FEED_URL_COUNT }, (_, index) => index)
  await write(
    `/* seedExplainData */ INSERT INTO relation__user__vouch__url
       (subject_id, object_id, created_by_id, created_at)
     SELECT $1::uuid, url_id, $1::uuid, at FROM UNNEST($2::uuid[], $3::timestamptz[]) AS s(url_id, at)
     ON CONFLICT DO NOTHING`,
    [
      prolificVoucherId,
      urlIndexes.map(index => seedUuid(index, '03')),
      urlIndexes.map(index => new Date(longAgo - (index / PROLIFIC_VOUCHES_PER_DAY) * DAY_MS)),
    ],
  )
  await write(
    `/* seedExplainData */ INSERT INTO url_vouch_notes (user_id, url_id, note)
     SELECT v.subject_id, v.object_id, 'A helpful guide.'
     FROM relation__user__vouch__url v
     WHERE v.deleted_at IS NULL ON CONFLICT DO NOTHING`,
  )
}
