// Optional choices count toward precision only. Recall measures mandatory choices.
export function topicMetrics(rows: readonly { passed: boolean | null; grader_detail?: unknown }[]) {
  const counts = new Map<
    string,
    { chosen: number; correct: number; expected: number; found: number }
  >()
  for (const { passed, grader_detail: detail } of rows) {
    if (
      passed === null ||
      !detail ||
      typeof detail !== 'object' ||
      !('kind' in detail) ||
      detail.kind !== 'topics'
    )
      continue
    if (!('expected' in detail && 'selected' in detail && 'unexpected' in detail))
      throw new TypeError('Missing topic grades')
    const expected = topicSet(detail.expected)
    const selected = topicSet(detail.selected)
    const unexpected = topicSet(detail.unexpected)
    for (const topic of new Set([...expected, ...selected])) {
      const count = counts.get(topic) ?? { chosen: 0, correct: 0, expected: 0, found: 0 }
      if (expected.has(topic)) {
        count.expected++
        if (selected.has(topic)) count.found++
      }
      if (selected.has(topic)) {
        count.chosen++
        if (!unexpected.has(topic)) count.correct++
      }
      counts.set(topic, count)
    }
  }
  return Array.from(counts, ([topic, count]) => ({
    topic,
    ...count,
    precision: count.chosen ? count.correct / count.chosen : null,
    recall: count.expected ? count.found / count.expected : null,
  }))
}

function topicSet(value: unknown): Set<string> {
  if (!Array.isArray(value) || !value.every((id: unknown) => typeof id === 'string'))
    throw new TypeError('Invalid topic grades')
  return new Set<string>(value)
}
