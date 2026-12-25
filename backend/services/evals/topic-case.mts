import assert from 'http-assert'
import { assertValidCandidateKeys } from './candidate-keys.mts'
import { topicOutputBudget } from './topic-budget.mts'

export type TopicCapture = (
  source: { kind: 'post'; id: string } | { kind: 'rss'; id: string },
) => Promise<{ topicId: string; name: string; topicType: string }[]>

export async function freezeTopics(
  input: {
    source:
      | { kind: 'custom'; title: string; body: string }
      | { kind: 'post' | 'rss' | 'story'; id: string }
    expectedLabels: readonly string[]
    acceptableLabels?: readonly string[]
    forbiddenLabels?: readonly string[]
    candidates?: { key: string; title: string; body: string }[]
  },
  capture?: TopicCapture,
) {
  const { source, expectedLabels, acceptableLabels = [], forbiddenLabels = [] } = input
  assert(
    source.kind === 'custom' || source.kind === 'post' || source.kind === 'rss',
    400,
    'Unsupported topic source',
  )
  let candidates: { key: string; title: string; body: string; topicType?: string }[] =
    input.candidates ?? []
  if (source.kind === 'post' || source.kind === 'rss') {
    assert(!candidates.length, 400, 'Source topics are captured automatically')
    assert(capture, 400, 'Topic capture required')
    const topics = await capture({ kind: source.kind, id: source.id })
    candidates = topics.map(({ topicId, name, topicType }) => ({
      key: topicId,
      title: name,
      body: '',
      topicType,
    }))
  }
  assert(topicOutputBudget(candidates), 400, 'Topic selection exceeds the response budget')
  const keys = assertValidCandidateKeys(candidates, 'Invalid topic candidates')
  const labels = [...expectedLabels, ...acceptableLabels, ...forbiddenLabels]
  assert(
    new Set(labels).size === labels.length && labels.every(key => keys.has(key)),
    400,
    'Topic labels must be disjoint candidate IDs',
  )
  const acceptable = new Set(acceptableLabels)
  const forbidden = new Set(forbiddenLabels)
  return candidates.map(({ key, title, topicType }) => ({
    key,
    title,
    body: '',
    // Display only. The title stays the raw topic name, which is model input.
    ...(source.kind === 'custom' ? {} : { topicType }),
    topicRole: acceptable.has(key)
      ? ('acceptable' as const)
      : forbidden.has(key)
        ? ('forbidden' as const)
        : undefined,
  }))
}
