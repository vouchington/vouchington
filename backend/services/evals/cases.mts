import { validatePrecisionFloor } from './precision-floor.mts'
import type { PlannedCase } from './run-types.mts'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import { firstVisibleRssTextField } from '@modules/utils'
import { admitCasePilot } from './admission.mts'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalJob } from '@queues/background/enqueues/evals'
import { beginTransaction, write } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { authorizeEvalScope, authorizeEvalSet } from './authorization.mts'
import { getEvalConfig } from './config.mts'
import { evalPage, evalPageSize } from './pagination.mts'

type SetInput = {
  classifierId: string
  communityId: string | null
  precisionFloor?: number
  graderKind: 'classifier' | 'topics' | 'story_choice' | 'story_post'
}
type Snapshot = { title: string; body: string }
type DirectSource = ({ kind: 'custom' } & Snapshot) | { kind: 'post'; id: string }
type CaseInput = {
  evalSetId: string
  source: DirectSource | { kind: 'rss'; id: string }
  expectedLabels: readonly string[]
  priority: PlannedCase['priority']
  required: boolean
  candidates?: (Snapshot & { key: string })[]
}
export type EvalCase = PlannedCase & {
  input_snapshot: Snapshot & { rss_media_type?: string; moderation_texts?: string[] }
  candidate_snapshot: NonNullable<CaseInput['candidates']>
  expected_labels: string[]
  source_visibility: 'public' | 'restricted' | 'private' | 'custom'
}

export async function createEvalSet(currentUserId: string, input: SetInput) {
  await authorizeEvalScope(currentUserId, input.communityId)
  const { precisionFloor = 0.8 } = input
  validatePrecisionFloor(precisionFloor)
  // lock-reason: prevents: restoring creator identity after deletion; writer: deleteUser.
  const { rows } = await write<{ id: string }>(sql`/* createEvalSet */
    INSERT INTO eval_sets (classifier_id, community_id, grader_kind, created_by_id, precision_floor)
    SELECT id, ${input.communityId}, ${input.graderKind}, ${currentUserId}, ${precisionFloor}
    FROM classifiers CROSS JOIN fn_lock_active_user_for_mutation(${currentUserId})
    WHERE id = ${input.classifierId} AND deleted_at IS NULL
    RETURNING id`)
  assert(rows[0], 404, 'Classifier unavailable')
  return rows[0].id
}

async function loadRssInput(id: string) {
  const { rows } = await write<{ fields: unknown[]; revision: string }>(sql`/* evalRssBody */
      SELECT jsonb_build_array(data->'content:encoded', data->'content', data->'description', data->'summary',
        data->'media:description') AS fields, xmin::text AS revision
      FROM rss_feed_items WHERE id = ${id} AND deleted_at IS NULL`)
  const item = rows[0]
  assert(item, 409, 'RSS source unavailable')
  return {
    kind: 'rss' as const,
    id,
    body: firstVisibleRssTextField(item.fields),
    revision: item.revision,
  }
}

// Project classifier inputs explicitly. In particular, never serialize a post, RSS payload,
// candidate object or user-supplied snapshot wholesale.
function caseSource(source: DirectSource | Awaited<ReturnType<typeof loadRssInput>>) {
  if (source.kind === 'custom') {
    return sql`SELECT ${source.title}::text, ${source.body}::text, 'custom'::eval_source_visibilities,
      NULL::uuid, NULL::uuid, NULL::uuid, '{}'::jsonb`
  }
  if (source.kind === 'rss') {
    // Keep the title and body from the same revision if a feed refresh overlaps capture.
    return sql`SELECT COALESCE(data->>'title', ''), ${source.body}::text,
      'public'::eval_source_visibilities, NULL::uuid, id, NULL::uuid,
      jsonb_build_object('rss_media_type',COALESCE(data->>'media_type','article'))
      FROM rss_feed_items WHERE id = ${source.id} AND deleted_at IS NULL
        AND xmin::text = ${source.revision}`
  }
  return sql`SELECT p.title, p.markdown,
    CASE WHEN c.visibility = 'private' THEN 'private'
         WHEN p.privacy <> 'public' OR p.broadcast <> 'everyone' OR p.approved_at IS NULL
           OR root.privacy <> 'public' OR root.broadcast <> 'everyone' OR root.approved_at IS NULL
           OR NOT `.append(
    buildDirectPostEligibilityFilter('p', 'root', {
      currentUserId: null,
      isModerationStaff: false,
    }),
  ).append(sql`
         THEN 'restricted' ELSE 'public' END::eval_source_visibilities,
    p.id, NULL::uuid, c.id,
    CASE WHEN cardinality(extra.texts)>0 THEN jsonb_build_object('moderation_texts',extra.texts)
      ELSE '{}'::jsonb END
    FROM posts p JOIN posts root ON root.id = COALESCE(p.root_post_id, p.id)
    JOIN view_posts v ON v.id=p.id
    CROSS JOIN LATERAL (
      SELECT array_remove(ARRAY[NULLIF(concat_ws(chr(10),v.experience_bonus_requirements,
        v.experience_outcome_text),'')],NULL) || ARRAY(
          SELECT 'Image ' || n || ' caption: ' || btrim(image->>'caption')
          FROM json_array_elements(v.images) WITH ORDINALITY AS images(image,n)
          WHERE btrim(image->>'caption') <> '' ORDER BY n
        ) AS texts
    ) extra
    LEFT JOIN communities c ON c.id = COALESCE(p.community_id, root.community_id)
    WHERE p.id = ${source.id} AND p.deleted_at IS NULL AND root.deleted_at IS NULL
      AND c.deleted_at IS NULL`)
}

export async function addEvalCase(
  currentUserId: string,
  input: CaseInput,
  enqueue = enqueueEvalJob,
) {
  const set = await authorizeEvalSet(currentUserId, input.evalSetId)
  const { community_id } = set
  const { maxCases } = getEvalConfig()
  const source = input.source.kind === 'rss' ? await loadRssInput(input.source.id) : input.source
  const candidates = (input.candidates ?? []).map(({ key, title, body }) => ({ key, title, body }))
  // Best-effort admission. Concurrent additions can each see room under the same limit.
  // lock-reason: prevents: restoring curator identity after deletion; writer: deleteUser.
  const statement = sql`/* addEvalCase */
    WITH source(title, body, visibility, post_id, item_id, community_id, context) AS (`
  statement.append(caseSource(source))
  statement.append(sql`)
    INSERT INTO eval_cases (eval_set_id, input_snapshot, source_visibility, source_post_id,
      source_rss_feed_item_id, expected_labels, priority, is_required, added_by_id, candidate_snapshot)
    SELECT ${input.evalSetId}, jsonb_build_object('title', title, 'body', body) || context,
      visibility, post_id, item_id, ${input.expectedLabels}, ${input.priority}, ${input.required},
      ${currentUserId}, ${JSON.stringify(candidates)}::jsonb
    FROM source CROSS JOIN fn_lock_active_user_for_mutation(${currentUserId})
    WHERE (${community_id}::uuid IS NULL OR visibility IN ('public', 'custom')
      OR community_id = ${community_id})
      AND (SELECT count(*) FROM (SELECT 1 FROM eval_cases
        WHERE eval_set_id = ${input.evalSetId} LIMIT ${maxCases}) existing) < ${maxCases}
    RETURNING id`)
  await using query = await beginTransaction()
  const { rows } = await query<{ id: string }>(statement)
  assert(rows[0], 409, 'Source unavailable for this set or case limit reached')
  const caseId = rows[0].id
  const jobId =
    community_id && !set.administrator
      ? await admitCasePilot({ query, currentUserId, input, set, caseId })
      : undefined
  await query.commit()
  if (jobId) await awaitReportedEnqueueAdmission(() => enqueue(jobId))
  return caseId
}

// This projection is also the export boundary. Check live deletion on the primary in case
// admission overlapped the delete transaction and missed its UPDATE of existing cases.
export async function listEvalCases(
  currentUserId: string,
  evalSetId: string,
  options: { before?: string; limit?: number } = {},
) {
  await authorizeEvalSet(currentUserId, evalSetId)
  const limit = evalPageSize(options.limit)
  const { rows } = await write<EvalCase & { source_deleted_at: Date | null }>(
    `/* listEvalCases */
     SELECT e.id, e.priority, e.is_required AS required, e.expected_labels, e.source_visibility,
       COALESCE(e.source_deleted_at, p.deleted_at, item.deleted_at) AS source_deleted_at,
       CASE WHEN COALESCE(e.source_deleted_at, p.deleted_at, item.deleted_at) IS NULL
         THEN e.input_snapshot
         ELSE jsonb_build_object('title', '[source deleted]', 'body', '[source deleted]')
       END AS input_snapshot,
       CASE WHEN COALESCE(e.source_deleted_at, p.deleted_at, item.deleted_at) IS NULL
         THEN e.candidate_snapshot ELSE '[]'::jsonb END AS candidate_snapshot
     FROM eval_cases e
     LEFT JOIN posts p ON p.id = e.source_post_id
     LEFT JOIN rss_feed_items item ON item.id = e.source_rss_feed_item_id
     WHERE e.eval_set_id = $1 AND e.id < $2
     ORDER BY e.id DESC LIMIT $3`,
    [evalSetId, options.before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff', limit + 1],
  )
  return evalPage(rows, limit)
}

/** Trusted runner only. Never use this projection for a display or export. */
export async function getEvalCaseForRun(
  evalSetId: string,
  caseId: string,
  keySource: 'platform' | 'byo',
) {
  const config = getEvalConfig()
  const { rows } = await write<EvalCase>(
    `/* getEvalCaseForRun */
     SELECT e.id, e.input_snapshot, e.candidate_snapshot, e.expected_labels,
       e.priority, e.is_required AS required, e.source_visibility
     FROM eval_cases e JOIN eval_sets s ON s.id = e.eval_set_id
     WHERE e.eval_set_id = $1 AND e.id = $2
       AND ($3 = 'platform' OR e.source_visibility IN ('public', 'custom'))
       AND CASE WHEN s.community_id IS NULL THEN $4::boolean ELSE $5::boolean END`,
    [evalSetId, caseId, keySource, config.adminEnabled, config.moderatorEnabled],
  )
  assert(rows[0], 403, 'Case unavailable for this run')
  return rows[0]
}
