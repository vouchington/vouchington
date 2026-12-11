import { describe, it, expect } from 'vitest'
import {
  toExperienceTopic,
  getInitialExperienceTemplateKey,
  getInitialStructuredData,
} from '../initial-state'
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
      topicType: 'card',
      vertical: 'credit_card',
    })
  })

  it('uses the facet for a bank account topic', () => {
    expect(toExperienceTopic(makeTopic('bank_account', 'bank_account'))).toEqual({
      id: 't1',
      name: 'Test Topic',
      topicType: 'bank_account',
      vertical: 'bank_account',
    })
  })

  it('selects a topic without a facet for a free-form experience', () => {
    expect(toExperienceTopic(makeTopic('rewards_program'))).toEqual({
      id: 't1',
      name: 'Test Topic',
      topicType: 'rewards_program',
      vertical: null,
    })
  })
})

describe('getInitialStructuredData', () => {
  it('returns empty object when no post and no initialExperienceTopic', () => {
    expect(getInitialStructuredData({})).toEqual({})
  })

  it('seeds the selected topic without saving the display currency as an explicit choice', () => {
    expect(
      getInitialStructuredData({
        initialExperienceTopic: { id: 't1', name: 'Chase Sapphire', vertical: 'credit_card' },
      }),
    ).toEqual({
      topic_ids: ['t1'],
      topic_name: 'Chase Sapphire',
      topic_template_key: 'credit_card',
    })
  })

  it('seeds a guide’s financial template from the profile before the topic is chosen', () => {
    expect(
      getInitialStructuredData({
        initialExperienceTemplateKey: 'credit_card',
        userFinancialProfile: {
          currency: 'cad',
          credit_score_range: '740-799',
        } as FinancialProfile,
      }),
    ).toEqual({ currency: 'cad', credit_score_range: '740-799' })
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

describe('getInitialExperienceTemplateKey', () => {
  it('uses a guide template when starting without a topic', () => {
    expect(getInitialExperienceTemplateKey({ initialExperienceTemplateKey: 'university' })).toBe(
      'university',
    )
  })

  it('keeps an explicit free-form topic or saved report', () => {
    const initialExperienceTopic = toExperienceTopic(makeTopic('rewards_program'))
    expect(
      getInitialExperienceTemplateKey({
        initialExperienceTopic,
        initialExperienceTemplateKey: 'university',
      }),
    ).toBeNull()
    expect(
      getInitialExperienceTemplateKey({
        post: { experience_template_key: null } as Post,
        initialExperienceTopic: toExperienceTopic(makeTopic('card', 'credit_card')),
      }),
    ).toBeNull()
  })
})
