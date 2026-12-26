import { describe, expect, it } from 'vitest'
import { primaryTopicOf } from '../primary-topic'

function topic(id: string) {
  return {
    __entity_type: 'topic' as const,
    id,
    name: `Topic ${id}`,
    slug: `topic-${id}`,
    topic_type: 'card',
    referral_program_id: null,
  }
}

// Equal votes rank the higher id first, so the additional topic leads the ranking.
const ranked = [topic('2'), topic('1')]

describe('primaryTopicOf', () => {
  it('names the topic an experience is about, not the highest ranked one', () => {
    const post = { post_related_topics: ranked, structured_data: { topic_ids: ['1', '2'] } }
    expect(primaryTopicOf(post)?.id).toBe('1')
  })

  it('names the highest ranked topic when voters removed the primary one', () => {
    const post = { post_related_topics: ranked, structured_data: { topic_ids: ['3', '1'] } }
    expect(primaryTopicOf(post)?.id).toBe('2')
  })

  it('names the highest ranked topic of a post without its own topic order', () => {
    expect(primaryTopicOf({ post_related_topics: ranked, structured_data: null })?.id).toBe('2')
  })

  it('names no topic when the post has none', () => {
    expect(primaryTopicOf({ post_related_topics: [], structured_data: null })).toBeUndefined()
  })
})
