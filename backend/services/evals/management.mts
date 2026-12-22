import { STORY_CLUSTERING_CLASSIFIER_SLUG } from '@voucha/types/entities/story-clustering-classifier'
import { write } from '@data-stores/psql'
import assert from 'http-assert'
import {
  assertGlobalAdminEvalSet,
  authorizeEvalScope,
  authorizeEvalSet,
  type EvalActor,
} from './authorization.mts'
import { getEvalConfig } from './config.mts'
import { evalPage, evalPageSize } from './pagination.mts'
import { readSlotTarget } from './community-slot-inventory.mts'
import { moderatorEvalsEnabled } from './moderator-evals-config.mts'
import { listPersonalKeys } from './provider-keys.mts'
import { createEvalSet } from './sets.mts'
import type { PlannedCase } from './run-types.mts'

export async function listEvalSets(
  actor: EvalActor,
  community: string | null,
  before?: string,
  versions?: { setId?: string; before?: string; id?: string },
) {
  // The workspace read still checks the administrator or moderator role, then reports that the
  // feature is off so the page can say so.
  const administrator = await authorizeEvalScope(actor, community, write, 403, {
    allowDisabled: true,
  })
  const { globalEnabled, moderatorEnabled } = getEvalConfig()
  const enabled = community === null ? globalEnabled : moderatorEnabled
  if (!enabled) {
    return {
      ...evalPage([], evalPageSize()),
      results: [],
      administrator,
      slot: false,
      quota: false,
      keys: [],
      enabled,
    }
  }
  const limit = evalPageSize()
  const versionLimit = Math.min(limit, 10)
  const { rows } = await write<{
    id: string
    classifier: string
    grader_kind: 'classifier' | keyof typeof graderSlugs
    created_at: Date
    prompt_id: string | null
    active_provider: string | null
    active_platform_eligible: boolean
    precision_floor: number
    personal_allowed: boolean
    case_count: number
    active_model: string | null
    active_prompt_created_at: Date | null
    last_status: string | null
    can_calibrate: boolean
    versions: { id: string; created_at: string; provider: string; platform_eligible: boolean }[]
  }>(
    `/* listEvalSets */
 SELECT s.id,s.created_at,s.grader_kind,c.slug AS classifier,p.id AS prompt_id,split_part(p.model_class::text,'/',1) AS active_provider,
 (CASE WHEN s.grader_kind='classifier' THEN COALESCE(p.model_class IN ('openai/luna','gemini/decision'),false) ELSE s.grader_kind='story_choice' OR p.model_class IS DISTINCT FROM 'gemini/decision' END) AS active_platform_eligible,s.precision_floor,
 (s.community_id IS NULL AND s.grader_kind='classifier' AND c.candidate_kind IN ('topic','story')) AS can_calibrate,
 ARRAY(SELECT jsonb_build_object('id',v.id,'created_at',v.created_at,
 'provider',split_part(v.model_class::text,'/',1),'platform_eligible',s.grader_kind <> 'classifier' OR v.model_class IN ('openai/luna','gemini/decision')) FROM classifier_prompt_versions v WHERE v.classifier_id=c.id AND v.deleted_at IS NULL AND (v.activated_at IS NULL OR (s.community_id IS NOT NULL AND v.deactivated_at IS NOT NULL))
 AND (s.grader_kind IN ('classifier','story_choice') OR v.model_class <> 'gemini/decision')
 AND (s.grader_kind <> 'classifier' OR v.model_class IN ('openai/luna','gemini/decision','typesafe/jev')) AND v.id < $4 AND ($7::uuid IS NULL OR v.id=$7) ORDER BY v.id DESC LIMIT $5) AS versions,
 p.model_class::text AS active_model, p.created_at AS active_prompt_created_at,
 (SELECT count(*)::integer FROM eval_cases e WHERE e.eval_set_id=s.id AND e.archived_at IS NULL) AS case_count,
 (SELECT r.status FROM eval_runs r WHERE r.eval_set_id=s.id AND r.retirement_started_at IS NULL ORDER BY r.id DESC LIMIT 1) AS last_status,
 NOT EXISTS(SELECT FROM eval_cases e WHERE e.eval_set_id=s.id AND e.archived_at IS NULL AND e.source_visibility NOT IN ('public','custom')) AS personal_allowed
 FROM eval_sets s JOIN classifiers c ON c.id=s.classifier_id
 LEFT JOIN classifier_prompt_versions p ON p.classifier_id=c.id AND p.activated_at IS NOT NULL AND p.deactivated_at IS NULL AND p.deleted_at IS NULL
 WHERE (s.community_id=$1 OR ($1::uuid IS NULL AND s.community_id IS NULL)) AND s.archived_at IS NULL
 AND (s.grader_kind='classifier' OR (s.community_id IS NULL AND s.grader_kind IN ('topics','story_choice','story_post')))
 AND ($6::uuid IS NULL OR s.id=$6) AND s.id<$2 AND c.deleted_at IS NULL ORDER BY s.id DESC LIMIT $3`,
    [
      community,
      before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      limit + 1,
      versions?.before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      versionLimit + 1,
      versions?.setId ?? null,
      versions?.id ?? null,
    ],
  )
  const limited = community !== null && !administrator
  const slot =
    !limited ||
    (moderatorEvalsEnabled() &&
      (await readSlotTarget({ query: write, communityId: community })).active)
  const quota =
    limited &&
    (
      await write(
        `/* evalFullRunUsage */ SELECT position FROM eval_quota_charges WHERE community_id=$1 AND eval_case_id IS NULL ORDER BY position LIMIT $2`,
        [community, getEvalConfig().fullRunsPerCommunity],
      )
    ).rows.length >= getEvalConfig().fullRunsPerCommunity
  const keys =
    community && moderatorEvalsEnabled()
      ? (await listPersonalKeys(actor.id)).filter(key => key.provider !== 'anthropic')
      : []
  const page = evalPage(rows, limit)
  const results = page.results.map(row => {
    const versionsPage = evalPage(row.versions, versionLimit)
    return {
      ...row,
      has_cases: row.case_count > 0,
      versions: versionsPage.results,
      versions_next_cursor: versionsPage.next_cursor,
    }
  })
  return { ...page, results, administrator, slot, quota, keys, enabled }
}

const graderSlugs = {
  story_choice: STORY_CLUSTERING_CLASSIFIER_SLUG,
  story_post: 'story-post',
  topics: 'autotagger-agent',
}

export function createManagedEvalSet(
  actor: EvalActor,
  input:
    | { classifier: string; communityId?: string; graderKind?: 'classifier' }
    | { graderKind: keyof typeof graderSlugs },
) {
  if (input.graderKind && input.graderKind !== 'classifier') {
    return createEvalSet(actor, {
      communityId: null,
      classifierSlug: graderSlugs[input.graderKind],
      graderKind: input.graderKind,
    })
  }
  return createEvalSet(actor, {
    communityId: input.communityId ?? null,
    classifierSlug: input.communityId ? 'community-moderation' : input.classifier,
    graderKind: 'classifier',
  })
}

export async function archiveEvalSet(actor: EvalActor, id: string) {
  await authorizeEvalSet(actor, id)
  const result = await write(
    `/* archiveEvalSet */ UPDATE eval_sets SET archived_at=CURRENT_TIMESTAMP WHERE id=$1 AND archived_at IS NULL`,
    [id],
  )
  assert(result.rowCount, 404, 'Eval set unavailable')
}

export async function updateEvalCase(
  actor: EvalActor,
  id: string,
  caseId: string,
  change: Partial<Omit<PlannedCase, 'id'>>,
) {
  const set = await authorizeEvalSet(actor, id)
  assert(!set.archived_at, 404, 'Eval set unavailable')
  const result = await write(
    `/* updateEvalCase */ UPDATE eval_cases SET priority=coalesce($3,priority),is_required=coalesce($4,is_required)
 WHERE eval_set_id=$1 AND id=$2 AND archived_at IS NULL`,
    [id, caseId, change.priority ?? null, change.required ?? null],
  )
  assert(result.rowCount, 404, 'Eval case unavailable')
}

export async function archiveEvalCase(actor: EvalActor, id: string, caseId: string) {
  const set = await authorizeEvalSet(actor, id)
  assert(!set.archived_at, 404, 'Eval set unavailable')
  const result = await write(
    `/* archiveEvalCase */ UPDATE eval_cases SET archived_at=CURRENT_TIMESTAMP
 WHERE eval_set_id=$1 AND id=$2 AND archived_at IS NULL`,
    [id, caseId],
  )
  assert(result.rowCount, 404, 'Eval case unavailable')
}

export async function assertPromotableEvalPrompt(
  actor: EvalActor,
  id: string,
  runId: string,
  promptId: string,
) {
  const set = await authorizeEvalSet(actor, id)
  assertGlobalAdminEvalSet(set)
  const target = await write(
    `/* evaluatedPrompt */ SELECT a.prompt_version_id FROM eval_run_arms a
 JOIN eval_runs r ON r.id = a.eval_run_id
 WHERE a.eval_set_id = $1 AND (r.id = $2 OR r.job_id = $2) AND a.classifier_id = $3
 AND a.prompt_version_id = $4 AND a.is_production_equivalent AND r.status = 'completed'
 AND r.retirement_started_at IS NULL
 LIMIT 1`,
    [id, runId, set.classifier_id, promptId],
  )
  assert(target.rowCount, 409, 'Prompt cannot be promoted')
  return { classifierId: set.classifier_id }
}
