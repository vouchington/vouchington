import { write } from '@data-stores/psql'
import { FEED_URL_COUNT, postSeedTimestampMs, seedUuid } from './common.mts'

export const URL_VOUCH_SEED_COUNT = 20_000
const MINUTES_APART = 5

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
  await write(
    `/* seedExplainData */ INSERT INTO url_vouch_notes (user_id, url_id, note)
     SELECT v.subject_id, COALESCE(u.canonical_url_id, u.id), 'A helpful guide.'
     FROM relation__user__vouch__url v JOIN urls u ON u.id=v.object_id
     WHERE v.deleted_at IS NULL ON CONFLICT DO NOTHING`,
  )
}
