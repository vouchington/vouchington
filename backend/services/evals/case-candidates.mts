import type { DirectSource } from './case-source.mts'
import type { PlannedCase } from './run-types.mts'
import { isUUID } from '@modules/utils/ids'
import assert from 'http-assert'

export type ScoreCriterion = { value: number; description: string }

export type ClassifierCandidateInput = {
  key: string
  title: string
  body: string
  candidateId?: string
  criteria?: readonly ScoreCriterion[]
}

export type FrozenClassifierCandidate = {
  key: string
  title: string
  body: string
  topicRole?: 'acceptable' | 'forbidden'
  candidateId?: string
  criteria?: ScoreCriterion[]
}

export function isValidScoreCriteria(criteria: unknown): criteria is readonly ScoreCriterion[] {
  if (!Array.isArray(criteria) || criteria.length < 2) return false
  const seenDescriptions = new Set<string>()
  for (const [index, item] of criteria.entries()) {
    const criterion = item as Partial<ScoreCriterion> | null
    if (
      !criterion ||
      typeof criterion !== 'object' ||
      criterion.value !== index ||
      typeof criterion.description !== 'string' ||
      !criterion.description.trim() ||
      seenDescriptions.has(criterion.description)
    ) {
      return false
    }
    seenDescriptions.add(criterion.description)
  }
  return true
}

export function freezeClassifierCandidates(
  candidates: readonly ClassifierCandidateInput[],
): FrozenClassifierCandidate[] {
  return candidates.map(({ key, title, body, candidateId, criteria }) => {
    if (candidateId !== undefined) {
      assert(isUUID(candidateId), 400, 'Invalid candidate identifier')
    }
    let frozenCriteria: ScoreCriterion[] | undefined
    if (criteria !== undefined) {
      assert(isValidScoreCriteria(criteria), 400, 'Invalid score criteria')
      frozenCriteria = criteria.map(({ value, description }) => ({ value, description }))
    }
    return {
      key,
      title,
      body,
      ...(candidateId !== undefined ? { candidateId } : {}),
      ...(frozenCriteria !== undefined ? { criteria: frozenCriteria } : {}),
    }
  })
}

export type CaseInput = {
  evalSetId: string
  source: DirectSource | { kind: 'rss'; id: string } | { kind: 'story'; id: string }
  expectedLabels: readonly string[]
  acceptableLabels?: readonly string[]
  forbiddenLabels?: readonly string[]
  priority: PlannedCase['priority']
  required: boolean
  candidates?: ClassifierCandidateInput[]
}
