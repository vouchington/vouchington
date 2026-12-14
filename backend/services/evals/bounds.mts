import type { QueryExecutor } from '@data-stores/psql'
import { isUUID } from '@modules/utils/ids'
import type { EffectiveBounds, ThresholdBounds } from './run-types.mts'

type SnapshotCandidateRef = { key: string; candidateId?: string }

type BoundPromptRef = {
  id: string
  candidate_kind: string
  lower_threshold: number
  upper_threshold: number
}

type EffectiveBoundRow = {
  prompt_version_id: string
  candidate_id: string
  threshold_id: string
  topic_id: string | null
  story_id: string | null
  topic_slug: string | null
  lower: number
  upper: number
}

export function boundsForCandidate(
  bounds: EffectiveBounds,
  key: string,
  candidateId?: string,
): ThresholdBounds {
  if (candidateId !== undefined) {
    const byId = bounds.candidates[candidateId]
    if (byId) return { lower: byId.lower, upper: byId.upper }
  }
  const byKey = bounds.candidates[key]
  if (byKey && (candidateId === undefined || byKey.candidate_id === candidateId)) {
    return { lower: byKey.lower, upper: byKey.upper }
  }
  return bounds.default
}

function collectCandidateLookups(
  cases: readonly { candidate_snapshot: readonly SnapshotCandidateRef[] }[],
) {
  const descriptors = new Map<string, SnapshotCandidateRef>()
  const keyTargets = new Map<string, string | null>()
  const ambiguousKeys = new Set<string>()
  const uuids = new Set<string>()
  const slugs = new Set<string>()

  for (const row of cases) {
    for (const candidate of row.candidate_snapshot) {
      const target = candidate.candidateId ?? null
      if (!keyTargets.has(candidate.key)) {
        keyTargets.set(candidate.key, target)
      } else if (keyTargets.get(candidate.key) !== target) {
        ambiguousKeys.add(candidate.key)
      }
      const lookupKey = `${candidate.key}\0${candidate.candidateId ?? ''}`
      if (!descriptors.has(lookupKey)) {
        descriptors.set(lookupKey, candidate)
      }
      if (candidate.candidateId && isUUID(candidate.candidateId)) {
        uuids.add(candidate.candidateId)
      }
      if (isUUID(candidate.key)) {
        uuids.add(candidate.key)
      } else if (candidate.key.startsWith('topic:')) {
        const suffix = candidate.key.slice('topic:'.length)
        if (isUUID(suffix)) uuids.add(suffix)
        else if (suffix.length > 0) slugs.add(suffix)
      } else if (candidate.key.startsWith('story:')) {
        const suffix = candidate.key.slice('story:'.length)
        if (isUUID(suffix)) uuids.add(suffix)
      }
    }
  }

  return {
    descriptors: [...descriptors.values()],
    ambiguousKeys,
    uuids: [...uuids],
    slugs: [...slugs],
  }
}

function rowMatchesCandidate(row: EffectiveBoundRow, candidate: SnapshotCandidateRef): boolean {
  if (candidate.candidateId !== undefined) return candidate.candidateId === row.candidate_id
  if (candidate.key === row.candidate_id) return true
  if (
    row.topic_id !== null &&
    (candidate.key === row.topic_id || candidate.key === `topic:${row.topic_id}`)
  ) {
    return true
  }
  if (row.topic_slug !== null && candidate.key === `topic:${row.topic_slug}`) return true
  if (
    row.story_id !== null &&
    (candidate.key === row.story_id || candidate.key === `story:${row.story_id}`)
  ) {
    return true
  }
  return false
}

/** Resolve prompt defaults and active candidate overrides in effect when a run is admitted. */
export async function loadEffectiveBoundsForPrompts(input: {
  query: QueryExecutor
  classifierId: string
  communityId: string | null
  prompts: readonly BoundPromptRef[]
  cases: readonly { candidate_snapshot: readonly SnapshotCandidateRef[] }[]
}): Promise<Map<string, EffectiveBounds>> {
  const result = new Map<string, EffectiveBounds>(
    input.prompts.map(prompt => [
      prompt.id,
      {
        default: { lower: prompt.lower_threshold, upper: prompt.upper_threshold },
        candidates: {},
      },
    ]),
  )
  if (input.prompts.length === 0 || input.prompts[0]!.candidate_kind === 'community_prompt') {
    return result
  }

  const { descriptors, ambiguousKeys, uuids, slugs } = collectCandidateLookups(input.cases)
  if (uuids.length === 0 && slugs.length === 0) return result

  const promptIds = input.prompts.map(prompt => prompt.id)
  const limit = Math.max(1, input.prompts.length * descriptors.length)
  const { rows } = await input.query<EffectiveBoundRow>(
    `/* evalEffectiveBounds */
     SELECT t.prompt_version_id,
       c.id AS candidate_id,
       t.id AS threshold_id,
       c.topic_id,
       c.story_id,
       topic.slug AS topic_slug,
       COALESCE(t.lower_threshold_override, p.default_lower_threshold)::float8 AS lower,
       COALESCE(t.upper_threshold_override, p.default_upper_threshold)::float8 AS upper
     FROM classifier_candidates c
     JOIN classifier_candidate_thresholds t
       ON t.classifier_id = c.classifier_id
       AND t.candidate_id = c.id
       AND t.prompt_version_id = ANY($3::uuid[])
       AND t.deactivated_at IS NULL
     JOIN classifier_prompt_versions p
       ON p.id = t.prompt_version_id
       AND p.classifier_id = c.classifier_id
       AND p.deleted_at IS NULL
     LEFT JOIN topics topic
       ON topic.id = c.topic_id
       AND topic.deleted_at IS NULL
       AND topic.merged_into_topic_id IS NULL
     WHERE c.classifier_id = $1
       AND c.community_id IS NOT DISTINCT FROM $2::uuid
       AND c.deleted_at IS NULL
       AND (
         c.id = ANY($4::uuid[])
         OR c.topic_id = ANY($4::uuid[])
         OR c.story_id = ANY($4::uuid[])
         OR topic.slug = ANY($5::text[])
       )
     LIMIT $6`,
    [input.classifierId, input.communityId, promptIds, uuids, slugs, limit],
  )

  for (const row of rows) {
    const bounds = result.get(row.prompt_version_id)
    if (!bounds) continue
    for (const candidate of descriptors) {
      if (!rowMatchesCandidate(row, candidate)) continue
      const entryKey = ambiguousKeys.has(candidate.key)
        ? candidate.candidateId !== undefined
          ? row.candidate_id
          : undefined
        : candidate.key
      if (!entryKey) continue
      bounds.candidates[entryKey] = {
        lower: row.lower,
        upper: row.upper,
        candidate_id: row.candidate_id,
        threshold_id: row.threshold_id,
      }
    }
  }

  return result
}
