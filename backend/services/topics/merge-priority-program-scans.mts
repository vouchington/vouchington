import type { TransactionQuery } from '@data-stores/psql'
import type { IncidentRow, IncidentScan } from './merge-priority-scan.mts'

export const programScans: readonly IncidentScan[] = [
  (query: TransactionQuery, participants, page, _row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.company_topic_id] AS topic_ids
      FROM rewards_program_topics p
      WHERE p.topic_id = ANY($1::uuid[])
      ORDER BY p.topic_id
      LIMIT $2::integer`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page single-key continuation */
      SELECT p.topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.company_topic_id] AS topic_ids
      FROM rewards_program_topics p
      WHERE p.topic_id = ANY($1::uuid[])
        AND p.topic_id > $2::uuid
      ORDER BY p.topic_id
      LIMIT $3::integer`,
          [participants, page, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.company_topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.company_topic_id] AS topic_ids
      FROM rewards_program_topics p
      WHERE p.company_topic_id = ANY($1::uuid[])
      ORDER BY p.company_topic_id, p.topic_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.company_topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.company_topic_id] AS topic_ids
      FROM rewards_program_topics p
      WHERE p.company_topic_id = ANY($1::uuid[])
        AND (p.company_topic_id, p.topic_id) > ($2::uuid, $3::uuid)
      ORDER BY p.company_topic_id, p.topic_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, _row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.company_topic_id] AS topic_ids
      FROM referral_program_topics p
      WHERE p.topic_id = ANY($1::uuid[])
      ORDER BY p.topic_id
      LIMIT $2::integer`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page single-key continuation */
      SELECT p.topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.company_topic_id] AS topic_ids
      FROM referral_program_topics p
      WHERE p.topic_id = ANY($1::uuid[])
        AND p.topic_id > $2::uuid
      ORDER BY p.topic_id
      LIMIT $3::integer`,
          [participants, page, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.company_topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.company_topic_id] AS topic_ids
      FROM referral_program_topics p
      WHERE p.company_topic_id = ANY($1::uuid[])
      ORDER BY p.company_topic_id, p.topic_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.company_topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.company_topic_id] AS topic_ids
      FROM referral_program_topics p
      WHERE p.company_topic_id = ANY($1::uuid[])
        AND (p.company_topic_id, p.topic_id) > ($2::uuid, $3::uuid)
      ORDER BY p.company_topic_id, p.topic_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, _row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.lifetime_version_id] AS topic_ids
      FROM rewards_program_status_topics p
      WHERE p.topic_id = ANY($1::uuid[])
      ORDER BY p.topic_id
      LIMIT $2::integer`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page single-key continuation */
      SELECT p.topic_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.lifetime_version_id] AS topic_ids
      FROM rewards_program_status_topics p
      WHERE p.topic_id = ANY($1::uuid[])
        AND p.topic_id > $2::uuid
      ORDER BY p.topic_id
      LIMIT $3::integer`,
          [participants, page, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.lifetime_version_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.lifetime_version_id] AS topic_ids
      FROM rewards_program_status_topics p
      WHERE p.lifetime_version_id = ANY($1::uuid[])
      ORDER BY p.lifetime_version_id, p.topic_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.lifetime_version_id AS page_key, p.topic_id AS row_key,
        ARRAY[p.topic_id, p.lifetime_version_id] AS topic_ids
      FROM rewards_program_status_topics p
      WHERE p.lifetime_version_id = ANY($1::uuid[])
        AND (p.lifetime_version_id, p.topic_id) > ($2::uuid, $3::uuid)
      ORDER BY p.lifetime_version_id, p.topic_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
]
