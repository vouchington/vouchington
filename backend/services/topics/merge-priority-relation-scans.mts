import type { TransactionQuery } from '@data-stores/psql'
import type { IncidentRow, IncidentScan } from './merge-priority-scan.mts'

export const relationScans: readonly IncidentScan[] = [
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.subject_id AS page_key, p.object_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__category__topic p
      WHERE p.subject_id = ANY($1::uuid[])
      ORDER BY p.subject_id, p.object_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.subject_id AS page_key, p.object_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__category__topic p
      WHERE p.subject_id = ANY($1::uuid[])
        AND (p.subject_id, p.object_id) > ($2::uuid, $3::uuid)
      ORDER BY p.subject_id, p.object_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.object_id AS page_key, p.subject_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__category__topic p
      WHERE p.object_id = ANY($1::uuid[])
      ORDER BY p.object_id, p.subject_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.object_id AS page_key, p.subject_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__category__topic p
      WHERE p.object_id = ANY($1::uuid[])
        AND (p.object_id, p.subject_id) > ($2::uuid, $3::uuid)
      ORDER BY p.object_id, p.subject_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.subject_id AS page_key, p.object_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__parent__topic p
      WHERE p.subject_id = ANY($1::uuid[])
      ORDER BY p.subject_id, p.object_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.subject_id AS page_key, p.object_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__parent__topic p
      WHERE p.subject_id = ANY($1::uuid[])
        AND (p.subject_id, p.object_id) > ($2::uuid, $3::uuid)
      ORDER BY p.subject_id, p.object_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.object_id AS page_key, p.subject_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__parent__topic p
      WHERE p.object_id = ANY($1::uuid[])
      ORDER BY p.object_id, p.subject_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.object_id AS page_key, p.subject_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__parent__topic p
      WHERE p.object_id = ANY($1::uuid[])
        AND (p.object_id, p.subject_id) > ($2::uuid, $3::uuid)
      ORDER BY p.object_id, p.subject_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.subject_id AS page_key, p.object_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__publisher_type__topic p
      WHERE p.subject_id = ANY($1::uuid[])
      ORDER BY p.subject_id, p.object_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.subject_id AS page_key, p.object_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__publisher_type__topic p
      WHERE p.subject_id = ANY($1::uuid[])
        AND (p.subject_id, p.object_id) > ($2::uuid, $3::uuid)
      ORDER BY p.subject_id, p.object_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.object_id AS page_key, p.subject_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__publisher_type__topic p
      WHERE p.object_id = ANY($1::uuid[])
      ORDER BY p.object_id, p.subject_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.object_id AS page_key, p.subject_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__publisher_type__topic p
      WHERE p.object_id = ANY($1::uuid[])
        AND (p.object_id, p.subject_id) > ($2::uuid, $3::uuid)
      ORDER BY p.object_id, p.subject_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.subject_id AS page_key, p.object_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__related__topic p
      WHERE p.subject_id = ANY($1::uuid[])
      ORDER BY p.subject_id, p.object_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.subject_id AS page_key, p.object_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__related__topic p
      WHERE p.subject_id = ANY($1::uuid[])
        AND (p.subject_id, p.object_id) > ($2::uuid, $3::uuid)
      ORDER BY p.subject_id, p.object_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
  (query: TransactionQuery, participants, page, row, limit) =>
    page === null
      ? query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page first */
      SELECT p.object_id AS page_key, p.subject_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__related__topic p
      WHERE p.object_id = ANY($1::uuid[])
      ORDER BY p.object_id, p.subject_id
      LIMIT (SELECT $2::integer)`,
          [participants, limit],
        )
      : query<IncidentRow>(
          `/* processTopicMergePriorityPreflightPage raw page composite continuation */
      SELECT p.object_id AS page_key, p.subject_id AS row_key,
        ARRAY[p.subject_id, p.object_id] AS topic_ids
      FROM relation__topic__related__topic p
      WHERE p.object_id = ANY($1::uuid[])
        AND (p.object_id, p.subject_id) > ($2::uuid, $3::uuid)
      ORDER BY p.object_id, p.subject_id
      LIMIT (SELECT $4::integer)`,
          [participants, page, row, limit],
        ),
]
