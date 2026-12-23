import { isUUID } from '@modules/utils/ids'
import type { CommunityRuleQuestion } from '@voucha/types/entities/community-moderation-classifier'
import assert from 'http-assert'
import { CANDIDATE_KEY_PATTERN } from './candidate-keys.mts'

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
  /** The question a community rule is asked; absent means `breaks`. */
  ruleQuestion?: CommunityRuleQuestion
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
  classifierPrimitive?: 'noul' | 'choice' | 'score',
): FrozenClassifierCandidate[] {
  const keys = new Set(candidates.map(c => c.key))
  assert(
    keys.size === candidates.length &&
      candidates.every(
        c => CANDIDATE_KEY_PATTERN.test(c.key) && Boolean(c.body.trim() || c.title.trim()),
      ),
    422,
    'Provide distinct candidate keys and nonempty questions',
  )
  assert(
    classifierPrimitive !== 'choice' || !keys.has('none'),
    422,
    'Candidate key "none" is reserved for choice classifiers',
  )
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
