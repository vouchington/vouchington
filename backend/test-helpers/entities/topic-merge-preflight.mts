import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import { processTopicMergeCompatibilityPage } from '../../services/topics/merge-preflight-pages.mts'
import { processTopicMergePriorityPreflightPage } from '../../services/topics/merge-priority-preflight.mts'

const compareUuid = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

export async function runTopicMergeCompatibilityTestPage(input: {
  sourceId: string
  destinationId: string
  position: number
  cursor: string | null
  limit: number
}) {
  await using query = await beginTransaction()
  const page = await processTopicMergeCompatibilityPage(
    query,
    input.sourceId,
    input.destinationId,
    input.position,
    input.cursor,
    input.limit,
  )
  await query.rollback()
  return page
}

export async function runTopicMergePriorityTestPage(input: {
  operationId: string
  participantIds: readonly string[]
  position: number
  cursorPageKey: string | null
  cursorRowKey: string | null
  limit: number
}) {
  await using query = await beginTransaction()
  const page = await processTopicMergePriorityPreflightPage(
    query,
    input.operationId,
    input.participantIds,
    input.position,
    input.cursorPageKey,
    input.cursorRowKey,
    input.limit,
  )
  await query.rollback()
  return page
}

export async function seedTopicMergePreflightReferralLinks(input: {
  userId: string
  sourceTopicId: string
  destinationTopicId: string
  count: number
  tombstoneIndices?: readonly number[]
  destinationConflictIndex?: number
  destinationTombstoneMatchIndex?: number
}) {
  const cohort = `test-preflight-links-${randomUUID()}`
  await write(
    `/* seedTopicMergePreflightReferralLinks subtypes */
      INSERT INTO referral_program_topics (topic_id)
      VALUES ($1::uuid), ($2::uuid) ON CONFLICT (topic_id) DO NOTHING`,
    [input.sourceTopicId, input.destinationTopicId],
  )
  const {
    rows: [hostname],
  } = await write<{ id: string }>(
    `/* seedTopicMergePreflightReferralLinks hostname */
      INSERT INTO url_hostnames (hostname) VALUES ($1) RETURNING id`,
    [`${cohort}.example.com`],
  )
  const { rows: urls } = await write<{ id: string }>(
    `/* seedTopicMergePreflightReferralLinks urls */
      INSERT INTO urls (url, hostname_id, pathname, search_params)
      SELECT 'https://' || $1 || '/p/' || entry.n, $2::uuid, '/p/' || entry.n, '{}'::jsonb
      FROM generate_series(1, $3::int) AS entry(n) RETURNING id`,
    [`${cohort}.example.com`, hostname!.id, input.count],
  )
  const urlIds = urls.map(row => row.id)
  const tombstones = new Set(input.tombstoneIndices ?? [])
  const { rows: inserted } = await write<{ id: string; url_id: string }>(
    `/* seedTopicMergePreflightReferralLinks source */
      INSERT INTO user_referral_program_links (
        user_id, referral_program_topic_id, url_id, created_via, deleted_at
      )
      SELECT $1::uuid, $2::uuid, item.url_id, 'system',
        CASE WHEN item.is_deleted THEN CURRENT_TIMESTAMP END
      FROM unnest($3::uuid[], $4::boolean[]) AS item(url_id, is_deleted) RETURNING id, url_id`,
    [input.userId, input.sourceTopicId, urlIds, urlIds.map((_, index) => tombstones.has(index))],
  )
  const ordered = inserted.toSorted((left, right) => compareUuid(left.id, right.id))
  for (const conflictIndex of [
    input.destinationTombstoneMatchIndex,
    input.destinationConflictIndex,
  ]) {
    if (conflictIndex === undefined) continue
    await write(
      `/* seedTopicMergePreflightReferralLinks destination */
        INSERT INTO user_referral_program_links (
          user_id, referral_program_topic_id, url_id, created_via
        ) VALUES ($1::uuid, $2::uuid, $3::uuid, 'system')`,
      [input.userId, input.destinationTopicId, ordered[conflictIndex]!.url_id],
    )
  }
  return {
    orderedIds: ordered.map(row => row.id),
    cleanup: async () => {
      await write(
        `/* cleanupTopicMergePreflightReferralLinks links */
          DELETE FROM user_referral_program_links WHERE url_id = ANY($1::uuid[])`,
        [urlIds],
      )
      await write(
        `/* cleanupTopicMergePreflightReferralLinks urls */
          DELETE FROM urls WHERE id = ANY($1::uuid[])`,
        [urlIds],
      )
      await write(
        `/* cleanupTopicMergePreflightReferralLinks hostname */
          DELETE FROM url_hostnames WHERE id = $1::uuid`,
        [hostname!.id],
      )
    },
  }
}

export async function seedTopicMergePriorityCategoryEdges(input: {
  userId: string
  sourceTopicId: string
  destinationTopicId: string
  edges: readonly (readonly [string, string])[]
}) {
  await write(
    `/* seedTopicMergePriorityCategoryEdges */
      INSERT INTO relation__topic__category__topic (subject_id, object_id, created_by_id)
      SELECT subject_id, object_id, $1::uuid
      FROM unnest($2::uuid[], $3::uuid[]) AS input(subject_id, object_id)`,
    [
      input.userId,
      input.edges.map(([subjectId]) => subjectId),
      input.edges.map(([, objectId]) => objectId),
    ],
  )
  const {
    rows: [operation],
  } = await write<{ id: string }>(
    `/* seedTopicMergePriorityCategoryEdges operation */
      INSERT INTO topic_merge_operations (source_topic_id, destination_topic_id, requested_by_id)
      VALUES ($1::uuid, $2::uuid, $3::uuid) RETURNING id`,
    [input.sourceTopicId, input.destinationTopicId, input.userId],
  )
  return {
    operationId: operation!.id,
    cleanup: async () => {
      await write(
        `/* cleanupTopicMergePriorityCategoryEdges operation */
          DELETE FROM topic_merge_operations WHERE id = $1::uuid`,
        [operation!.id],
      )
      await write(
        `/* cleanupTopicMergePriorityCategoryEdges relations */
          DELETE FROM relation__topic__category__topic WHERE subject_id = ANY($1::uuid[])`,
        [[input.sourceTopicId, input.destinationTopicId]],
      )
    },
  }
}
