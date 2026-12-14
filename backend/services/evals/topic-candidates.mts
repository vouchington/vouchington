import { topicOutputBudget } from './topic-budget.mts'
import type { CaseInput, EvalCase } from './cases.mts'
import assert from 'http-assert'
export type Capture = (
  source: Exclude<CaseInput['source'], { kind: 'custom' }>,
) => Promise<{ topicId: string; name: string }[]>

export async function freezeTopics(
  input: CaseInput,
  capture?: Capture,
): Promise<EvalCase['candidate_snapshot']> {
  const { source, expectedLabels, acceptableLabels = [], forbiddenLabels = [] } = input
  let candidates = input.candidates ?? []
  if (source.kind !== 'custom') {
    assert(!candidates.length, 400, 'Source topics are captured automatically')
    assert(capture, 400, 'Topic capture required')
    const topics = await capture(source)
    candidates = topics.map(({ topicId, name }) => ({ key: topicId, title: name, body: '' }))
  }
  assert(topicOutputBudget(candidates), 400, 'Topic selection exceeds the response budget')
  const keys = new Set(candidates.map(c => c.key))
  assert(
    keys.size &&
      keys.size === candidates.length &&
      candidates.every(c => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(c.key) && c.title.trim()),
    400,
    'Invalid topic candidates',
  )
  const labels = [...expectedLabels, ...acceptableLabels, ...forbiddenLabels]
  assert(
    new Set(labels).size === labels.length && labels.every(key => keys.has(key)),
    400,
    'Topic labels must be disjoint candidate IDs',
  )
  const acceptable = new Set(acceptableLabels)
  const forbidden = new Set(forbiddenLabels)
  return candidates.map(({ key, title }) => ({
    key,
    title,
    body: '',
    topicRole: acceptable.has(key) ? 'acceptable' : forbidden.has(key) ? 'forbidden' : undefined,
  }))
}
