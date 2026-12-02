import { randomInt } from 'node:crypto'
import { write } from '@data-stores/psql'
import { seedUser } from '../run-support.mts'
import { seedUuidAtTimestamp } from './common.mts'
import { cleanupCopyrightRestoreFixtures } from './copyright-restore-cleanup.mts'

const HOLDS_CASES = 20
const HOLDS_TARGETS_PER_CASE = 120
const HOLDS_SKEW_ROWS = 1_000
const ANALYZE_HOLDS_SQL = `/* analyzeLateHolds */
  ANALYZE copyright_notices, copyright_notice_targets, copyright_restrictions,
    copyright_legal_hold_restrictions, copyright_notice_legal_hold_assessments`

function makeIds(baseMs: number, count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    seedUuidAtTimestamp(baseMs + index, index % 4096),
  )
}

export async function seedCopyrightLateHoldRestrictions() {
  const baseMs = Date.UTC(1970, 0, 1, 2) + randomInt(60_000)
  const targetCount = HOLDS_CASES * HOLDS_TARGETS_PER_CASE
  const notices = makeIds(baseMs, HOLDS_CASES)
  const holdSubs = makeIds(baseMs + 10_000, HOLDS_CASES)
  const holdAssessments = makeIds(baseMs + 20_000, HOLDS_CASES)
  const [imageId] = makeIds(baseMs + 30_000, 1)
  const placements = makeIds(baseMs + 40_000, HOLDS_TARGETS_PER_CASE)
  const targets = makeIds(baseMs + 50_000, targetCount)
  const targetNotices = notices.flatMap(id => Array<string>(HOLDS_TARGETS_PER_CASE).fill(id))
  const targetPlacements = notices.flatMap(() => placements)
  const targetSubs = holdSubs.flatMap(id => Array<string>(HOLDS_TARGETS_PER_CASE).fill(id))

  await write(
    `/* seedLateHolds:notices */ INSERT INTO copyright_notices
      (id, jurisdiction, legal_basis, received_at, accepted_at, claimant_contact_ciphertext,
        work_description, policy_version)
      SELECT id, 'us_dmca', 'copyright', CURRENT_TIMESTAMP - interval '30 days',
        CURRENT_TIMESTAMP - interval '29 days', 'v1:explain', 'Late hold capacity fixture', 'v1'
      FROM unnest($1::uuid[]) AS t(id)`,
    [notices],
  )
  await write(
    `/* seedLateHolds:subs */ INSERT INTO copyright_notice_submissions
      (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
      SELECT id, notice_id, 'court_or_ccb_hold', CURRENT_TIMESTAMP - interval '2 days',
        'staff', 'v1:explain'
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, notice_id)`,
    [holdSubs, notices],
  )
  await write(
    `/* seedLateHolds:assessments */ INSERT INTO copyright_notice_legal_hold_assessments
      (id, copyright_notice_submission_id, assessed_at, assessed_by_id, is_from_original_claimant,
        proceeding_kind, commenced_at, is_same_material, rationale_ciphertext)
      SELECT id, sub_id, CURRENT_TIMESTAMP - interval '1 day', $3::uuid, true, 'federal_court',
        CURRENT_TIMESTAMP - interval '3 days', true, 'v1:explain'
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, sub_id)`,
    [holdAssessments, holdSubs, seedUser.id],
  )
  await write(
    `/* seedLateHolds:image */ INSERT INTO retained_image_identities (id, created_by_id)
      VALUES ($1::uuid, $2::uuid)`,
    [imageId, seedUser.id],
  )
  await write(
    `/* seedLateHolds:bindings */ INSERT INTO retained_image_placement_bindings
      (placement_id, image_id, binding_family)
      SELECT id, $2::uuid, 'post' FROM unnest($1::uuid[]) AS t(id)`,
    [placements, imageId],
  )
  await write(
    `/* seedLateHolds:targets */ INSERT INTO copyright_notice_targets
      (id, copyright_notice_id, placement_id, placement_revision, hosted_use_url)
      SELECT id, notice_id, placement_id, 1, 'https://example.test/explain-late-hold'
      FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS t(id, notice_id, placement_id)`,
    [targets, targetNotices, targetPlacements],
  )
  for (let round = 0; round < 3; round++) {
    const restrictionIds = makeIds(baseMs + 100_000 + round * 10_000, targetCount)
    const daysAgo = 8 - round * 2
    await write(
      `/* seedLateHolds:lifted */ INSERT INTO copyright_restrictions
        (id, copyright_notice_target_id, copyright_notice_submission_id, imposed_at, lifted_at)
        SELECT id, target_id, sub_id, CURRENT_TIMESTAMP - ($4::int || ' days')::interval,
          CASE WHEN $5::int = 2 AND (ord % 4) IN (0, 1)
            THEN CURRENT_TIMESTAMP - interval '12 hours'
            ELSE CURRENT_TIMESTAMP - (($4::int - 1) || ' days')::interval END
        FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) WITH ORDINALITY
          AS t(id, target_id, sub_id, ord)`,
      [restrictionIds, targets, targetSubs, daysAgo, round],
    )
  }
  const skewIds = makeIds(baseMs + 150_000, HOLDS_SKEW_ROWS)
  await write(
    `/* seedLateHolds:skew */ INSERT INTO copyright_restrictions
      (id, copyright_notice_target_id, copyright_notice_submission_id, imposed_at, lifted_at)
      SELECT id, $2::uuid, $3::uuid,
        CURRENT_TIMESTAMP - interval '20 hours' + (ord || ' seconds')::interval,
        CURRENT_TIMESTAMP - interval '18 hours' + (ord || ' seconds')::interval
      FROM unnest($1::uuid[]) WITH ORDINALITY AS t(id, ord)`,
    [skewIds, targets[0], holdSubs[0]],
  )
  const activeIndices = targets.map((_, idx) => idx).filter(idx => idx % 4 === 1 || idx % 4 === 2)
  const activeIds = makeIds(baseMs + 200_000, activeIndices.length)
  await write(
    `/* seedLateHolds:active */ INSERT INTO copyright_restrictions
      (id, copyright_notice_target_id, copyright_notice_submission_id, imposed_at)
      SELECT id, target_id, sub_id, CURRENT_TIMESTAMP - interval '6 hours'
      FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS t(id, target_id, sub_id)`,
    [
      activeIds,
      activeIndices.map(idx => targets[idx]!),
      activeIndices.map(idx => holdSubs[Math.floor(idx / HOLDS_TARGETS_PER_CASE)]!),
    ],
  )
  await write(
    `/* seedLateHolds:holdBindings */ INSERT INTO copyright_legal_hold_restrictions
      (copyright_restriction_id, copyright_notice_legal_hold_assessment_id)
      SELECT id, assessment_id
      FROM unnest($1::uuid[], $2::uuid[]) WITH ORDINALITY AS t(id, assessment_id, ord)
      WHERE ord % 2 = 0`,
    [
      activeIds,
      activeIndices.map(idx => holdAssessments[Math.floor(idx / HOLDS_TARGETS_PER_CASE)]!),
    ],
  )
  await write(ANALYZE_HOLDS_SQL)

  const cleanup = async () => {
    await write(
      `/* cleanupCopyrightLateHolds:bindings */
      DELETE FROM copyright_legal_hold_restrictions
      WHERE copyright_notice_legal_hold_assessment_id = ANY($1::uuid[])`,
      [holdAssessments],
    )
    await cleanupCopyrightRestoreFixtures(notices, placements, imageId!, {
      analyzeSql: ANALYZE_HOLDS_SQL,
      hasLegalHoldAssessments: true,
    })
  }

  return {
    assessmentId: holdAssessments[0]!,
    chunkTargetIds: targets.slice(0, 100).toSorted(),
    receivedAt: new Date(Date.now() - 24 * 3_600_000),
    seededRows: {
      copyright_notice_targets: targetCount,
      copyright_restrictions: targetCount * 3 + HOLDS_SKEW_ROWS + activeIndices.length,
      copyright_legal_hold_restrictions: Math.floor(activeIndices.length / 2),
      copyright_notice_legal_hold_assessments: HOLDS_CASES,
    },
    cleanup,
  }
}
