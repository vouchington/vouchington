import assert from 'http-assert'
import { CANDIDATE_KEY_PATTERN } from './story-post-case.mts'
import { topicOutputBudget } from './topic-budget.mts'

export type TopicCapture = (
  source: { kind: 'post'; id: string } | { kind: 'rss'; id: string },
) => Promise<{ topicId: string; name: string }[]>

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
  let candidates = input.candidates ?? []
  if (source.kind === 'post' || source.kind === 'rss') {
    assert(!candidates.length, 400, 'Source topics are captured automatically')
    assert(capture, 400, 'Topic capture required')
    const topics = await capture({ kind: source.kind, id: source.id })
    candidates = topics.map(({ topicId, name }) => ({ key: topicId, title: name, body: '' }))
  }
  assert(topicOutputBudget(candidates), 400, 'Topic selection exceeds the response budget')
  const keys = new Set(candidates.map(c => c.key))
  assert(
    keys.size &&
      keys.size === candidates.length &&
      candidates.every(c => CANDIDATE_KEY_PATTERN.test(c.key) && c.title.trim()),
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
    topicRole: acceptable.has(key)
      ? ('acceptable' as const)
      : forbidden.has(key)
        ? ('forbidden' as const)
        : undefined,
  }))
}
