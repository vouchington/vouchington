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
  threshold_id: string | null
  topic_id: string | null
  story_id: string | null
  topic_slug: string | null
  lower: number
  upper: number
}

type TokenSets = {
  candidateIds: Set<string>
  topicIds: Set<string>
  storyIds: Set<string>
  topicSlugs: Set<string>
}

function ownEntry(
  record: Record<string, EffectiveBounds['candidates'][string]> | undefined,
  key: string,
) {
  return record && Object.hasOwn(record, key) ? record[key] : undefined
}

export function boundsForCandidate(
  bounds: EffectiveBounds,
  key: string,
  candidateId?: string,
): ThresholdBounds {
  const byId = candidateId !== undefined ? ownEntry(bounds.by_candidate_id, candidateId) : undefined
  if (byId && (byId.candidate_id === undefined || byId.candidate_id === candidateId)) {
    return { lower: byId.lower, upper: byId.upper }
  }
  const byKey = ownEntry(bounds.candidates, key)
  if (byKey && (candidateId === undefined || byKey.candidate_id === candidateId)) {
    return { lower: byKey.lower, upper: byKey.upper }
  }
  return bounds.default
}

function addLookupToken(key: string, tokens: TokenSets) {
  if (isUUID(key)) {
    tokens.candidateIds.add(key)
    tokens.topicIds.add(key)
    tokens.storyIds.add(key)
    return
  }
  const match = /^(topic|story):(.+)$/.exec(key)
  if (!match) return
  if (match[1] === 'story') {
    if (isUUID(match[2]!)) tokens.storyIds.add(match[2]!)
  } else {
    ;(isUUID(match[2]!) ? tokens.topicIds : tokens.topicSlugs).add(match[2]!)
  }
}

function rowMatchesCandidate(row: EffectiveBoundRow, candidate: SnapshotCandidateRef): boolean {
  if (candidate.candidateId !== undefined) return candidate.candidateId === row.candidate_id
  const candidates = [row.candidate_id]
  if (row.topic_id) candidates.push(row.topic_id, `topic:${row.topic_id}`)
  if (row.topic_slug) candidates.push(`topic:${row.topic_slug}`)
  if (row.story_id) candidates.push(row.story_id, `story:${row.story_id}`)
  return candidates.includes(candidate.key)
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
  const keyBinding = new Map<string, string | null>()
  const tokens: TokenSets = {
    candidateIds: new Set<string>(),
    topicIds: new Set<string>(),
    storyIds: new Set<string>(),
    topicSlugs: new Set<string>(),
  }
  for (const row of input.cases) {
    for (const candidate of row.candidate_snapshot) {
      descriptors.set(`${candidate.key}\0${candidate.candidateId ?? ''}`, candidate)
      if (candidate.candidateId === undefined) {
        keyBinding.set(candidate.key, null)
        addLookupToken(candidate.key, tokens)
      } else {
        const prev = keyBinding.get(candidate.key)
        keyBinding.set(
          candidate.key,
          prev === undefined || prev === candidate.candidateId ? candidate.candidateId : null,
        )
        if (isUUID(candidate.candidateId)) tokens.candidateIds.add(candidate.candidateId)
      }
    }
  }
  const tokenCount =
    tokens.candidateIds.size + tokens.topicIds.size + tokens.storyIds.size + tokens.topicSlugs.size
  if (!tokenCount) return result

  const promptIds = input.prompts.map(prompt => prompt.id)
  const limit = Math.max(1, input.prompts.length * tokenCount)
  const { rows } = await input.query<EffectiveBoundRow>(
    `/* evalEffectiveBounds */
     SELECT p.id AS prompt_version_id,
       c.id AS candidate_id,
       t.id AS threshold_id,
       c.topic_id,
       c.story_id,
       topic.slug AS topic_slug,
       COALESCE(t.lower_threshold_override, p.default_lower_threshold)::float8 AS lower,
       COALESCE(t.upper_threshold_override, p.default_upper_threshold)::float8 AS upper
     FROM classifier_candidates c
     JOIN classifier_prompt_versions p
       ON p.classifier_id = c.classifier_id
       AND p.id = ANY($3::uuid[])
       AND p.deleted_at IS NULL
     LEFT JOIN classifier_candidate_thresholds t
       ON t.classifier_id = c.classifier_id
       AND t.candidate_id = c.id
       AND t.prompt_version_id = p.id
       AND t.deactivated_at IS NULL
     LEFT JOIN topics topic
       ON topic.id = c.topic_id
       AND topic.deleted_at IS NULL
       AND topic.merged_into_topic_id IS NULL
     WHERE c.classifier_id = $1
       AND c.community_id IS NOT DISTINCT FROM $2::uuid
       AND c.deleted_at IS NULL
       AND (
         c.id = ANY($4::uuid[])
         OR c.topic_id = ANY($5::uuid[])
         OR c.story_id = ANY($6::uuid[])
         OR topic.slug = ANY($7::text[])
       )
     LIMIT $8`,
    [
      input.classifierId,
      input.communityId,
      promptIds,
      [...tokens.candidateIds],
      [...tokens.topicIds],
      [...tokens.storyIds],
      [...tokens.topicSlugs],
      limit,
    ],
  )

  for (const row of rows) {
    const bounds = result.get(row.prompt_version_id)
    if (!bounds) continue
    const entry = {
      lower: row.lower,
      upper: row.upper,
      candidate_id: row.candidate_id,
      ...(row.threshold_id !== null ? { threshold_id: row.threshold_id } : {}),
    }
    for (const candidate of descriptors.values()) {
      if (!rowMatchesCandidate(row, candidate)) continue
      if (candidate.candidateId !== undefined) {
        if (row.threshold_id === null) continue
        bounds.by_candidate_id ??= {}
        bounds.by_candidate_id[row.candidate_id] = entry
      }
      if (
        candidate.candidateId === undefined ||
        keyBinding.get(candidate.key) === candidate.candidateId
      ) {
        bounds.candidates[candidate.key] = entry
      }
    }
  }

  return result
}
