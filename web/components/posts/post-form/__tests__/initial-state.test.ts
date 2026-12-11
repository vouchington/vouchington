import { describe, it, expect } from 'vitest'
import { toExperienceTopic, getInitialStructuredData } from '../initial-state'
import type { Topic } from '@/types/topics'
import type { Post } from '@/types/posts'
import type { FinancialProfile } from '@/types/my'

function makeTopic(topic_type: string, experience_template_key: string | null = null): Topic {
  return { id: 't1', name: 'Test Topic', topic_type, slug: 't1', experience_template_key } as Topic
}

describe('toExperienceTopic', () => {
  it('uses the credit_card facet for a card topic', () => {
    expect(toExperienceTopic(makeTopic('card', 'credit_card'))).toEqual({
      id: 't1',
      name: 'Test Topic',
      vertical: 'credit_card',
    })
  })

  it('uses the facet for a bank account topic', () => {
    expect(toExperienceTopic(makeTopic('bank_account', 'bank_account'))).toEqual({
      id: 't1',
      name: 'Test Topic',
      vertical: 'bank_account',
    })
  })

  it('selects a topic without a facet for a free-form experience', () => {
    expect(toExperienceTopic(makeTopic('rewards_program'))).toEqual({
      id: 't1',
      name: 'Test Topic',
      vertical: null,
    })
  })
})

describe('getInitialStructuredData', () => {
  it('returns empty object when no post and no initialExperienceTopic', () => {
    expect(getInitialStructuredData({})).toEqual({})
  })

  it('returns structured data with topic_ids, topic_name and the default currency when only initialExperienceTopic provided', () => {
    expect(
      getInitialStructuredData({
        initialExperienceTopic: { id: 't1', name: 'Chase Sapphire', vertical: 'credit_card' },
      }),
    ).toEqual({
      topic_ids: ['t1'],
      topic_name: 'Chase Sapphire',
      topic_template_key: 'credit_card',
      currency: 'usd',
    })
  })

  it('seeds the profile credit score the form already displays', () => {
    expect(
      getInitialStructuredData({
        initialExperienceTopic: { id: 't1', name: 'Chase Sapphire', vertical: 'credit_card' },
        userFinancialProfile: {
          currency: 'usd',
          credit_score_range: '740-799',
        } as FinancialProfile,
      }),
    ).toMatchObject({ topic_ids: ['t1'], currency: 'usd', credit_score_range: '740-799' })
  })

  it('merges topic_name into post structured_data when both post and initialExperienceTopic are provided', () => {
    const post = { structured_data: { topic_ids: ['t1'], result: 'approved' } } as unknown as Post
    expect(
      getInitialStructuredData({
        post,
        initialExperienceTopic: { id: 't1', name: 'Chase Sapphire', vertical: 'credit_card' },
      }),
    ).toEqual({
      topic_ids: ['t1'],
      result: 'approved',
      topic_name: 'Chase Sapphire',
      topic_template_key: 'credit_card',
    })
  })

  it('returns post structured_data unchanged when post has structured_data but no initialExperienceTopic', () => {
    const post = { structured_data: { topic_ids: ['t1'], result: 'approved' } } as unknown as Post
    expect(getInitialStructuredData({ post })).toEqual({ topic_ids: ['t1'], result: 'approved' })
  })
})
