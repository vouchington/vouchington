import { createHash } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import { postSeedTimestampMs, seedUuid, seedUuidAtTimestamp } from './common.mts'

const POST_BASE = 3_700_000
const NOTICE_BASE = 3_730_000
const CAPABILITY_BASE = 3_740_000
const FIXTURE_TIME = Date.UTC(2098, 0, 1)
const EXPIRED_CAPABILITY_TIME = Date.UTC(2020, 0, 1)
const ADMIN_REVIEW_FIXTURE_COUNT = 201
export const ASSOCIATION_BACKGROUND_NOTICE_COUNT = 20_000
const ASSOCIATION_BACKGROUND_HALF_COUNT = ASSOCIATION_BACKGROUND_NOTICE_COUNT / 2
// Straddle `019e0000-d100` (copyright-accepted-pages) so accepted notices sit in the middle of the
// UUIDv7 range rather than at a boundary that lets Merge Join underprice a full pkey scan.
const ASSOCIATION_BACKGROUND_LOW_PREFIX = seedUuid(0, 'c8').slice(0, -12)
const ASSOCIATION_BACKGROUND_HIGH_PREFIX = seedUuid(0, 'dd').slice(0, -12)
export const ASSOCIATION_FIXTURE_COUNT = 2_001
export const ASSOCIATION_SEEDED_NOTICE_COUNT =
  ASSOCIATION_BACKGROUND_NOTICE_COUNT + ASSOCIATION_FIXTURE_COUNT
export const GUEST_CAPABILITY_FIXTURE_COUNT = 101

export const ADMIN_REVIEW_FIXTURE_IDS = Array.from(
  { length: ADMIN_REVIEW_FIXTURE_COUNT },
  (_, index) => seedUuidAtTimestamp(FIXTURE_TIME, POST_BASE + index),
)
  .toSorted()
  .toReversed()
export const ASSOCIATION_FIXTURE_IDS = Array.from(
  { length: ASSOCIATION_FIXTURE_COUNT },
  (_, index) => seedUuidAtTimestamp(FIXTURE_TIME, NOTICE_BASE + index),
)
  .toSorted()
  .toReversed()
export const GUEST_CAPABILITY_FIXTURE_IDS = Array.from(
  { length: GUEST_CAPABILITY_FIXTURE_COUNT },
  (_, index) =>
    seedUuidAtTimestamp(
      index === 0 ? EXPIRED_CAPABILITY_TIME : FIXTURE_TIME,
      CAPABILITY_BASE + index,
    ),
)
  .toSorted()
  .toReversed()

const backgroundCapabilityIds = Array.from({ length: 400 }, (_, index) =>
  seedUuidAtTimestamp(
    FIXTURE_TIME,
    index < 200
      ? CAPABILITY_BASE - 200 + index
      : CAPABILITY_BASE + GUEST_CAPABILITY_FIXTURE_COUNT + index,
  ),
)
const allCapabilityIds = [...GUEST_CAPABILITY_FIXTURE_IDS, ...backgroundCapabilityIds]
const capabilityNoticeIds = allCapabilityIds.map(
  (_, index) =>
    ASSOCIATION_FIXTURE_IDS[index < GUEST_CAPABILITY_FIXTURE_COUNT ? 0 : 1 + (index % 25)]!,
)
export const GUEST_CAPABILITY_SEEDED_ROWS = allCapabilityIds.length
export const ASSOCIATION_QUERY = 'association-6374-explain-fixture'
const ASSOCIATION_CLAIMANT_ID = seedUuidAtTimestamp(FIXTURE_TIME, NOTICE_BASE - 1)
// The association scan is global. Its terminal-page fixture reserves the two lowest UUIDv7 IDs
// so arbitrary older notices from other scenarios cannot consume its candidate budget.
export const ASSOCIATION_TERMINAL_CURSOR_ID = seedUuidAtTimestamp(0, 1)
export const ASSOCIATION_TERMINAL_NOTICE_ID = seedUuidAtTimestamp(0, 0)
const associationNoticeIds = [...ASSOCIATION_FIXTURE_IDS, ASSOCIATION_TERMINAL_NOTICE_ID]
export const ASSOCIATION_MATCH_IDS = ASSOCIATION_FIXTURE_IDS.filter((_, index) => index % 5 !== 4)

/**
 * Bulk non-matching notices shared by the cached seed and the association scenario. One 1,001-row
 * search page is a small fraction of `copyright_notices` and the backward primary-key scan wins
 * cleanly even after earlier rolled-back fixtures bloat the index and autovacuum truncates the
 * heap. Their UUIDv7 IDs sit strictly between `ASSOCIATION_TERMINAL_CURSOR_ID` and
 * `ASSOCIATION_FIXTURE_IDS`, with `accepted_at` and `claimant_user_id` left NULL and recent
 * `last_legal_activity_at` so unrelated copyright scenarios ignore them.
 */
export async function seedCopyrightAssociationBackgroundNotices(): Promise<void> {
  console.log(
    `Seeding ${ASSOCIATION_BACKGROUND_NOTICE_COUNT} copyright association background notices...`,
  )
  const receivedAt = new Date(postSeedTimestampMs(0)).toISOString()
  await using transaction = await beginTransaction()
  // Insert in UUIDv7 order so the cached snapshot heap matches ordinary intake layout.
  await transaction(
    `/* seedCopyrightAssociationBackgroundNotices */ INSERT INTO copyright_notices (
       id, jurisdiction, legal_basis, received_at, last_legal_activity_at,
       claimant_contact_ciphertext, claimant_display_name, work_description, policy_version
     ) SELECT fixture.id, 'us_dmca', 'copyright', $5::timestamptz, $5::timestamptz,
       'explain-fixture-contact', 'Other notice',
       'Explain association background notice', 'explain-v1'
     FROM (
       SELECT (
         CASE WHEN n < $2::int THEN $3::text ELSE $4::text END
         || lpad(to_hex(CASE WHEN n < $2::int THEN n ELSE n - $2::int END), 12, '0')
       )::uuid AS id
       FROM generate_series(0, $1::int - 1) AS n
     ) AS fixture
     WHERE NOT EXISTS (
       SELECT 1 FROM retained_copyright_notice_identities retained WHERE retained.id = fixture.id
     )
     ORDER BY fixture.id`,
    [
      ASSOCIATION_BACKGROUND_NOTICE_COUNT,
      ASSOCIATION_BACKGROUND_HALF_COUNT,
      ASSOCIATION_BACKGROUND_LOW_PREFIX,
      ASSOCIATION_BACKGROUND_HIGH_PREFIX,
      receivedAt,
    ],
  )
  await transaction.commit()
}

/** Idempotent, token-free fixtures for explain runs against the disposable analysis database. */
export async function seedAdminReviewAndGuestReadFixtures(seedUserId: string): Promise<void> {
  // Standalone scenario runs also need the background cohort before measuring a page.
  await seedCopyrightAssociationBackgroundNotices()
  await using transaction = await beginTransaction()
  const { rows: retained } = await transaction<{ fixture_is_partial: boolean }>(
    `/* checkAssociationSearchFixtureOwnership */ SELECT EXISTS (
       SELECT 1 FROM unnest($1::uuid[]) fixture(id)
       JOIN retained_copyright_notice_identities retained ON retained.id = fixture.id
       LEFT JOIN copyright_notices notice ON notice.id = fixture.id
       WHERE notice.id IS NULL
     ) AS fixture_is_partial`,
    [associationNoticeIds],
  )
  if (retained[0]?.fixture_is_partial)
    throw new Error('Association search fixture has a retained identity without its notice')

  await transaction(
    `/* seedAdminReviewReadPosts */ INSERT INTO posts (
       id, created_by_id, post_type, title, markdown, created_via,
       gemini_embedding_2_content_sha256, llm_moderation_content_sha256, rejected_at
     ) SELECT id, $2::uuid, 'discussion', 'Review queue explain fixture',
       'Review queue explain fixture body', 'system', decode(repeat('00', 32), 'hex'),
       decode(repeat('00', 32), 'hex'), '2098-01-01T00:00:00Z'::timestamptz
     FROM unnest($1::uuid[]) AS fixture(id) ON CONFLICT (id) DO NOTHING`,
    [ADMIN_REVIEW_FIXTURE_IDS, seedUserId],
  )
  await transaction(
    `/* seedAssociationSearchClaimant */ INSERT INTO users (id, username)
     VALUES ($1, 'seed-association-search-claimant') ON CONFLICT (id) DO NOTHING`,
    [ASSOCIATION_CLAIMANT_ID],
  )
  // Insert in UUIDv7 order to model the heap layout of ordinary notice intake.
  await transaction(
    `/* seedAssociationSearchNotices */ INSERT INTO copyright_notices (
       id, jurisdiction, legal_basis, received_at, claimant_contact_ciphertext,
       claimant_display_name, work_description, policy_version, claimant_user_id
     ) SELECT fixture.id, 'us_dmca', 'copyright', '2098-01-01T00:00:00Z'::timestamptz,
       'explain-fixture-contact',
       CASE WHEN fixture.id = ANY($2::uuid[]) THEN $3 ELSE 'Other notice' END,
       'Explain association search work', 'explain-v1', $4::uuid
     FROM unnest($1::uuid[]) AS fixture(id)
     WHERE NOT EXISTS (
       SELECT 1 FROM retained_copyright_notice_identities retained WHERE retained.id = fixture.id
     )
     ORDER BY fixture.id`,
    [
      associationNoticeIds,
      [...ASSOCIATION_MATCH_IDS, ASSOCIATION_TERMINAL_NOTICE_ID],
      ASSOCIATION_QUERY,
      ASSOCIATION_CLAIMANT_ID,
    ],
  )
  await transaction(
    `/* seedGuestCapabilityReadIdentities */ INSERT INTO copyright_notice_guest_capability_identities (
       id, copyright_notice_id
     ) SELECT id, notice_id FROM unnest($1::uuid[], $2::uuid[]) AS fixture(id, notice_id) ON CONFLICT (id) DO NOTHING`,
    [allCapabilityIds, capabilityNoticeIds],
  )
  const tokenHashes = allCapabilityIds.map(id =>
    createHash('sha256').update(`explain-guest-capability:${id}`).digest('hex'),
  )
  const expiredId = GUEST_CAPABILITY_FIXTURE_IDS.at(-1)
  const expiryTimes = allCapabilityIds.map(id =>
    id === expiredId ? '2020-01-30T00:00:00Z' : '2098-01-30T00:00:00Z',
  )
  const revokedTimes = allCapabilityIds.map((id, index) =>
    id !== expiredId && index % 4 === 0 ? '2098-01-02T00:00:00Z' : null,
  )
  await transaction(
    `/* seedGuestCapabilityReadRows */ INSERT INTO copyright_notice_guest_capabilities (
       id, copyright_notice_id, token_hash, issued_by_id, expires_at, revoked_at
     ) SELECT id, notice_id, token_hash, $3::uuid, expires_at, revoked_at
     FROM unnest($1::uuid[], $2::uuid[], $4::text[], $5::timestamptz[], $6::timestamptz[])
       AS fixture(id, notice_id, token_hash, expires_at, revoked_at) ON CONFLICT (id) DO NOTHING`,
    [allCapabilityIds, capabilityNoticeIds, seedUserId, tokenHashes, expiryTimes, revokedTimes],
  )
  await transaction(
    '/* analyzeAdminReviewAndGuestReadFixtures */ ANALYZE posts, copyright_notice_guest_capabilities',
  )
  await transaction.commit()
  await write('/* vacuumAssociationSearchFixtures */ VACUUM (ANALYZE) copyright_notices')
}
