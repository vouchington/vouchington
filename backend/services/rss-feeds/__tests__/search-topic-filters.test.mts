import { describe, expect, it } from 'vitest'
import { feedTopicFilters } from '../search-topic-filters.mts'

const shape = (options: Parameters<typeof feedTopicFilters>[0]) => {
  const { filters, ...rest } = feedTopicFilters(options)
  return { ...rest, values: filters.map(filter => filter.values) }
}

describe('feedTopicFilters', () => {
  it('adds nothing without topics', () => {
    expect(shape({ include_descendants: true })).toEqual({
      topicIds: [],
      values: [],
      includesDescendants: false,
      usesAnyDescendantTopics: false,
    })
  })

  it('matches one topic, any of several, or none when a feed must have them all', () => {
    expect(shape({ topic_id: 'a', topic_ids: ['a'] }).values).toEqual([['a']])
    expect(shape({ topic_ids: ['a', 'b'] }).values).toEqual([[['a', 'b']]])
    for (const options of [
      { topic_ids: ['a', 'b'], topic_match: 'all' as const },
      { topic_id: 'a', topic_ids: ['b'] },
    ]) {
      expect(feedTopicFilters(options).filters.map(filter => filter.text)).toEqual(['FALSE'])
    }
  })

  it('starts from the descendants for any topic, and filters by each root for all of them', () => {
    expect(shape({ topic_ids: ['a', 'b'], include_descendants: true })).toEqual({
      topicIds: ['a', 'b'],
      values: [],
      includesDescendants: true,
      usesAnyDescendantTopics: true,
    })
    expect(shape({ topic_ids: ['a', 'b'], topic_match: 'all', include_descendants: true })).toEqual(
      {
        topicIds: ['a', 'b'],
        values: [['a'], ['b']],
        includesDescendants: true,
        usesAnyDescendantTopics: false,
      },
    )
  })
})
