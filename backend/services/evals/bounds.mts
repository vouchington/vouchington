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
  const byId = candidateId === undefined ? undefined : bounds.candidates[candidateId]
  if (byId) return { lower: byId.lower, upper: byId.upper }
  const byKey = bounds.candidates[key]
  if (byKey && (candidateId === undefined || byKey.candidate_id === candidateId)) {
    return { lower: byKey.lower, upper: byKey.upper }
  }
  return bounds.default
}

function addLookupToken(key: string, uuids: Set<string>, slugs: Set<string>) {
  if (isUUID(key)) {
    uuids.add(key)
    return
  }
  const colon = key.indexOf(':')
  if (colon === -1) return
  const prefix = key.slice(0, colon)
  const suffix = key.slice(colon + 1)
  if (!suffix || (prefix !== 'topic' && prefix !== 'story')) return
  if (isUUID(suffix)) uuids.add(suffix)
  else if (prefix === 'topic') slugs.add(suffix)
}

function rowMatchesCandidate(row: EffectiveBoundRow, candidate: SnapshotCandidateRef): boolean {
  if (candidate.candidateId !== undefined) return candidate.candidateId === row.candidate_id
  const candidates = [row.candidate_id]
  if (row.topic_id) candidates.push(row.topic_id, `topic:${row.topic_id}`)
  if (row.topic_slug) candidates.push(`topic:${row.topic_slug}`)
  if (row.story_id) candidates.push(row.story_id, `story:${row.story_id}`)
  return candidates.includes(candidate.key)
}

function resolveEntryKey(
  candidate: SnapshotCandidateRef,
  row: EffectiveBoundRow,
  keyOnlyKeys: ReadonlySet<string>,
  explicitIdsByKey: ReadonlyMap<string, ReadonlySet<string>>,
): string {
  if (candidate.candidateId === undefined) return candidate.key
  if (keyOnlyKeys.has(candidate.key) || (explicitIdsByKey.get(candidate.key)?.size ?? 0) > 1) {
    return row.candidate_id
  }
  return candidate.key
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
  if (!input.prompts.length || input.prompts[0]!.candidate_kind === 'community_prompt')
    return result

  const descriptors = new Map<string, SnapshotCandidateRef>()
  const keyOnlyKeys = new Set<string>()
  const explicitIdsByKey = new Map<string, Set<string>>()
  const uuids = new Set<string>()
  const slugs = new Set<string>()
  for (const row of input.cases) {
    for (const candidate of row.candidate_snapshot) {
      descriptors.set(`${candidate.key}\0${candidate.candidateId ?? ''}`, candidate)
      if (candidate.candidateId === undefined) {
        keyOnlyKeys.add(candidate.key)
      } else {
        const ids = explicitIdsByKey.get(candidate.key) ?? new Set<string>()
        ids.add(candidate.candidateId)
        explicitIdsByKey.set(candidate.key, ids)
        if (isUUID(candidate.candidateId)) uuids.add(candidate.candidateId)
      }
      addLookupToken(candidate.key, uuids, slugs)
    }
  }
  if (!uuids.size && !slugs.size) return result

  const promptIds = input.prompts.map(prompt => prompt.id)
  const limit = Math.max(1, input.prompts.length * descriptors.size)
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
    [input.classifierId, input.communityId, promptIds, [...uuids], [...slugs], limit],
  )

  for (const row of rows) {
    const bounds = result.get(row.prompt_version_id)
    if (!bounds) continue
    for (const candidate of descriptors.values()) {
      if (!rowMatchesCandidate(row, candidate)) continue
      const entryKey = resolveEntryKey(candidate, row, keyOnlyKeys, explicitIdsByKey)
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
