import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { BAN_EVASION_BAN_LOOKBACK_DAYS } from '@services/communities/ban-evasion/config'
import { seedUser } from '../run-support.mts'
import { resolveSeedAnchor, SEED_ANCHOR_DATE_ENV } from '../seed-data/seed-anchor.mts'
import { runCommunityBanHistoryCapacity } from './community-ban-embedding-capacity.mts'
import { runCommunityBanReferralSignalCapacity } from './community-ban-referral-signal-capacity.mts'

const HISTORICAL_POSTS = 128
const ACTIVE_BANS = 64

async function seedBanSignalPosts(
  transaction: TransactionQuery,
  userIds: string[],
  communityIds: string[],
) {
  const suffix = randomUUID().slice(0, 12)
  const { dayAnchorMs } = resolveSeedAnchor(process.env[SEED_ANCHOR_DATE_ENV])
  await transaction(
    `/* seedCommunityBanHashUsers */
    INSERT INTO users (id, username)
    SELECT id, 'explain-hash-' || $2 || '-' || n
    FROM unnest($1::uuid[]) WITH ORDINALITY AS fixture(id, n)`,
    [userIds, suffix],
  )
  await transaction(
    `/* seedCommunityBanHashScopes */
    INSERT INTO communities (id, name, slug, created_by_id, created_via)
    SELECT id, 'Ban hash fixture', 'explain-hash-' || $2 || '-' || n, $3, 'system'
    FROM unnest($1::uuid[]) WITH ORDINALITY AS fixture(id, n)`,
    [communityIds, suffix, seedUser.id],
  )
  await transaction(
    `/* seedCommunityBanHashBans */
    WITH cases AS (
      INSERT INTO moderation_cases (reported_user_id)
      SELECT id FROM unnest($1::uuid[]) WITH ORDINALITY AS fixture(id, n) WHERE n > 1
      RETURNING id, reported_user_id
    )
    INSERT INTO community_bans (id, community_id, user_id, banned_by_id, expires_at, lifted_at, case_id)
    SELECT uuidv7($5::timestamptz - CURRENT_TIMESTAMP
      - CASE WHEN n = 5 THEN ($4::int + 1) * interval '1 day'
        WHEN n = 2 THEN interval '3 days' ELSE interval '2 days' END),
      ($2::uuid[])[CASE WHEN n = 6 THEN 2 ELSE 1 END], users.id, $3,
      CASE WHEN n = 4 THEN CURRENT_TIMESTAMP - interval '1 day' END,
      CASE WHEN n = 3 THEN CURRENT_TIMESTAMP - interval '1 day' END, cases.id
    FROM unnest($1::uuid[]) WITH ORDINALITY AS users(id, n) JOIN cases ON users.id = cases.reported_user_id`,
    [userIds, communityIds, seedUser.id, BAN_EVASION_BAN_LOOKBACK_DAYS, new Date(dayAnchorMs)],
  )
  const { rows } = await transaction<{ id: string; title: string }>(
    `/* seedCommunityBanHashPosts */
    INSERT INTO posts
      (id, community_id, created_by_id, post_type, title, markdown, created_via, approved_at,
       broadcast, privacy, gemini_embedding_2_content_sha256, llm_moderation_content_sha256)
    SELECT uuidv7(-post_number * interval '30 minutes'),
      ($2::uuid[])[CASE WHEN author_number = 6 THEN 2 ELSE 1 END], user_id,
      'discussion', author_number || '-' || post_number, 'Capacity fixture', 'system',
      CURRENT_TIMESTAMP, 'everyone', 'public', digest, digest
    FROM unnest($1::uuid[]) WITH ORDINALITY AS users(user_id, author_number)
    CROSS JOIN LATERAL generate_series(1, CASE WHEN author_number = 1 THEN $3::int ELSE 1 END)
      AS fixture(post_number)
    CROSS JOIN LATERAL (
      SELECT sha256(convert_to($4 || CASE
        WHEN author_number = 2 OR (author_number = 1 AND post_number = $3) THEN '-match'
        WHEN author_number BETWEEN 3 AND 6 OR (author_number = 1 AND post_number = 1) THEN '-stale'
        ELSE '-' || author_number || '-' || post_number
      END, 'UTF8')) AS digest
    ) AS hashes
    RETURNING id, title`,
    [userIds, communityIds, HISTORICAL_POSTS, suffix],
  )
  return rows
}

export async function runCommunityBanSignalCapacity(): Promise<void> {
  const userIds = Array.from({ length: ACTIVE_BANS + 5 }, () => randomUUID())
  const [candidateId, bannedId] = userIds
  const communityIds = [randomUUID(), randomUUID()]
  const [communityId] = communityIds
  assert.ok(communityId && candidateId && bannedId)
  await using transaction = await beginTransaction()
  const posts = await seedBanSignalPosts(transaction, userIds, communityIds)
  const stalePostId = posts.find(post => post.title === '1-1')?.id
  const matchingPostId = posts.find(post => post.title === `1-${HISTORICAL_POSTS}`)?.id
  assert.ok(stalePostId && matchingPostId)
  const history = { communityId, candidateId, bannedId, matchingPostId, stalePostId }
  await runCommunityBanHistoryCapacity(transaction, history, 'hash')

  await transaction(
    `/* seedCommunityBanEmbeddingVectors */
    UPDATE posts
    SET gemini_embedding_2_embedding = (
      CASE WHEN id = $2 OR created_by_id = $3 THEN ARRAY[1,0,0]
        WHEN id = $4 OR created_by_id = ANY($5::uuid[]) THEN ARRAY[0,1,0]
        WHEN created_by_id = $6 THEN ARRAY[0,-1,0]
        ELSE ARRAY[0,0,1] END || array_fill(0, ARRAY[1533])
    )::halfvec(1536)
    WHERE id = ANY($1::uuid[])`,
    [
      posts.map(post => post.id),
      matchingPostId,
      bannedId,
      stalePostId,
      userIds.slice(2, 6),
      candidateId,
    ],
  )
  await runCommunityBanHistoryCapacity(transaction, history, 'embedding')
  await runCommunityBanReferralSignalCapacity(transaction, communityId, userIds)
}
