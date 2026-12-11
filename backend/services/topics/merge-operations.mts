import { beginTransaction, write } from '@data-stores/psql'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueTopicMergePage } from '@queues/background/enqueues/topic-merge-enqueues'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import { currentUserCanMergeTopic } from './authorization.mts'
import { lockAndAssertMergeParticipants } from './merge-preflight.mts'
import type { Topic } from './types.mts'

type TopicMergeOperationStatus = 'queued' | 'running' | 'completed' | 'failed'

export type PublicTopicMergeOperation = {
  id: string
  source_topic_id: string
  destination_topic_id: string
  status: TopicMergeOperationStatus
  stage: string
  created_at: Date
  completed_at: Date | null
  error_code: string | null
}

type OperationRow = PublicTopicMergeOperation & { generation: number }

const operationProjection = `id, source_topic_id, destination_topic_id,
  CASE WHEN completed_at IS NOT NULL THEN 'completed'
    WHEN failed_at IS NOT NULL THEN 'failed'
    WHEN started_at IS NOT NULL THEN 'running'
    ELSE 'queued' END AS status,
  stage::text AS stage, created_at, completed_at,
  CASE WHEN failed_at IS NOT NULL THEN error_code ELSE NULL END AS error_code, generation`

/** Reserves both live topics before queue admission, without running merge work in the request. */
export async function createTopicMergeOperation(
  currentUser: PrivateUser,
  sourceTopic: Topic,
  destinationTopic: Topic,
  experienceTemplateKey?: string | null,
): Promise<PublicTopicMergeOperation> {
  assert(currentUserCanMergeTopic(currentUser), 403, 'Forbidden')
  assert(sourceTopic.id !== destinationTopic.id, 409, 'Cannot merge a topic into itself')
  await using query = await beginTransaction()
  await lockAndAssertMergeParticipants(query, sourceTopic.id, destinationTopic.id)
  const { rows } = await query<OperationRow>(
    `/* createTopicMergeOperation */
    INSERT INTO topic_merge_operations (source_topic_id, destination_topic_id, requested_by_id)
    SELECT source.id, destination.id, $3::uuid
    FROM topics source
    JOIN topics destination ON destination.id = $2::uuid
      AND destination.deleted_at IS NULL AND destination.merged_into_topic_id IS NULL
    WHERE source.id = $1::uuid
      AND source.deleted_at IS NULL AND source.merged_into_topic_id IS NULL
      AND source.topic_type = destination.topic_type
      AND NOT EXISTS (
        SELECT 1 FROM topic_aliases
        WHERE alias = source.slug AND unlink_requested_at IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM topic_merge_operations operation
        WHERE operation.completed_at IS NULL AND operation.failed_at IS NULL
          AND (operation.source_topic_id IN ($1::uuid, $2::uuid)
            OR operation.destination_topic_id IN ($1::uuid, $2::uuid))
      )
    RETURNING ${operationProjection}`,
    [sourceTopic.id, destinationTopic.id, currentUser.id],
  )
  const operation = rows[0]
  assert(operation, 409, 'A topic merge is already in progress')
  // Re-read the facets after acquiring the topic locks so a concurrent topic edit is visible.
  const { rows: facets } = await query<{ topic_id: string; template_key: string }>(
    `/* readTopicMergeExperienceTemplates */ SELECT topic_id, template_key
      FROM experience_topics WHERE topic_id = ANY($1::uuid[])`,
    [[operation.source_topic_id, operation.destination_topic_id]],
  )
  const choice = resolveExperienceTemplateSelection(facets, operation, experienceTemplateKey)
  if (choice !== undefined) {
    await query(
      `/* recordTopicMergeExperienceTemplate */ INSERT INTO topic_merge_experience_templates
        (operation_id, template_key) VALUES ($1::uuid, $2::experience_template_keys)`,
      [operation.id, choice],
    )
  }
  await query.commit()
  await awaitReportedEnqueueAdmission(() =>
    enqueueTopicMergePage(operation.id, operation.generation),
  )
  return toPublicOperation(operation)
}

function resolveExperienceTemplateSelection(
  rows: { topic_id: string; template_key: string }[],
  operation: OperationRow,
  choice: string | null | undefined,
): string | null | undefined {
  const source = rows.find(row => row.topic_id === operation.source_topic_id)?.template_key ?? null
  const destination =
    rows.find(row => row.topic_id === operation.destination_topic_id)?.template_key ?? null
  assert(
    choice !== undefined || source === destination,
    409,
    'Choose an experience template to keep',
  )
  assert(
    choice === undefined || choice === source || choice === destination,
    409,
    'The selected experience template no longer belongs to either topic',
  )
  return source === destination ? undefined : choice
}

export async function getTopicMergeOperation(
  currentUser: PrivateUser,
  sourceTopicId: string,
  operationId: string,
): Promise<PublicTopicMergeOperation | null> {
  assert(currentUserCanMergeTopic(currentUser), 403, 'Forbidden')
  const { rows } = await write<OperationRow>(
    `/* getTopicMergeOperation */ SELECT ${operationProjection}
      FROM topic_merge_operations WHERE id = $1::uuid AND source_topic_id = $2::uuid`,
    [operationId, sourceTopicId],
  )
  return rows[0] ? toPublicOperation(rows[0]) : null
}

function toPublicOperation(row: OperationRow): PublicTopicMergeOperation {
  const { generation: _generation, ...operation } = row
  return operation
}
