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

export function freezeClassifierCandidates(
  candidates: readonly ClassifierCandidateInput[],
): FrozenClassifierCandidate[] {
  return candidates.map(({ key, title, body, candidateId, criteria }) => {
    if (candidateId !== undefined) {
      assert(isUUID(candidateId), 400, 'Invalid candidate identifier')
    }
    let frozenCriteria: ScoreCriterion[] | undefined
    if (criteria !== undefined) {
      const items: readonly unknown[] = criteria
      assert(items.length >= 2, 400, 'Score criteria require at least two ordered levels')
      frozenCriteria = items.map((item, index) => {
        const criterion = item as Partial<ScoreCriterion> | null
        const prev = index > 0 ? (items[index - 1] as ScoreCriterion) : undefined
        assert(
          criterion !== null &&
            typeof criterion === 'object' &&
            typeof criterion.value === 'number' &&
            Number.isFinite(criterion.value) &&
            typeof criterion.description === 'string' &&
            criterion.description.trim().length > 0 &&
            (prev === undefined || criterion.value > prev.value),
          400,
          'Invalid score criteria',
        )
        return { value: criterion.value, description: criterion.description }
      })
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
