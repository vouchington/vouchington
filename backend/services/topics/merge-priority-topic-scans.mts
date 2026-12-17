// no-mistakes-disable-file postgres-required-predicates: priority scans must visit deleted and merged rows because their endpoint references still participate in merge arbitration.
import type { TransactionQuery } from '@data-stores/psql'
import type { IncidentRow, IncidentScan } from './merge-priority-scan.mts'

export const topicScans: readonly IncidentScan[] = [
  (query: TransactionQuery, participants, page, _row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.id AS page_key, p.id AS row_key,
        ARRAY[p.id, p.rewards_program_topic_id, p.referral_program_topic_id] AS topic_ids
      FROM topics p
      WHERE p.id = ANY($1::uuid[])
      ORDER BY p.id
      LIMIT $2::integer`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page single-key continuation */
      SELECT p.id AS page_key, p.id AS row_key,
        ARRAY[p.id, p.rewards_program_topic_id, p.referral_program_topic_id] AS topic_ids
      FROM topics p
      WHERE p.id = ANY($1::uuid[])
        AND p.id > $2::uuid
      ORDER BY p.id
      LIMIT $3::integer`,
          [participants, page, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.rewards_program_topic_id AS page_key, p.id AS row_key,
        ARRAY[p.id, p.rewards_program_topic_id, p.referral_program_topic_id] AS topic_ids
      FROM topics p
      WHERE p.rewards_program_topic_id = ANY($1::uuid[])
      ORDER BY p.rewards_program_topic_id, p.id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.rewards_program_topic_id AS page_key, p.id AS row_key,
        ARRAY[p.id, p.rewards_program_topic_id, p.referral_program_topic_id] AS topic_ids
      FROM topics p
      WHERE p.rewards_program_topic_id = ANY($1::uuid[])
        AND (p.rewards_program_topic_id, p.id) > ($2::uuid, $3::uuid)
      ORDER BY p.rewards_program_topic_id, p.id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.referral_program_topic_id AS page_key, p.id AS row_key,
        ARRAY[p.id, p.rewards_program_topic_id, p.referral_program_topic_id] AS topic_ids
      FROM topics p
      WHERE p.referral_program_topic_id = ANY($1::uuid[])
      ORDER BY p.referral_program_topic_id, p.id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.referral_program_topic_id AS page_key, p.id AS row_key,
        ARRAY[p.id, p.rewards_program_topic_id, p.referral_program_topic_id] AS topic_ids
      FROM topics p
      WHERE p.referral_program_topic_id = ANY($1::uuid[])
        AND (p.referral_program_topic_id, p.id) > ($2::uuid, $3::uuid)
      ORDER BY p.referral_program_topic_id, p.id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
]
