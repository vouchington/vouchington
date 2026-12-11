import { describe, expect, it } from 'vitest'
import {
  nativeExperiencePostResponse,
  nativeExperiencePostsRecord,
  normalizeNativeExperiencePostBody,
  normalizeNativeExperiencePostQuery,
} from './native-experience-wire.mts'

describe('native experience REST wire boundary', () => {
  it('normalizes only released post search names and exact post type values', () => {
    expect(
      normalizeNativeExperiencePostQuery({
        post_types: 'discussion,data_point, data_point',
        data_point_topic: 'credit-cards',
        data_point_vertical: 'credit_card',
        data_point_result: 'approved',
        data_point_credit_score_range: '740-799',
        q: 'I mention data_point in ordinary search text',
      }),
    ).toEqual({
      post_types: 'discussion,experience, experience',
      experience_topic: 'credit-cards',
      experience_template_key: 'credit_card',
      experience_result: 'approved',
      experience_credit_score_range: '740-799',
      q: 'I mention data_point in ordinary search text',
    })
    expect(normalizeNativeExperiencePostQuery({ post_types: ['data_point', 4, null] })).toEqual({
      post_types: ['experience', 4, null],
    })
    expect(normalizeNativeExperiencePostQuery({ post_types: null })).toEqual({ post_types: null })
  })

  it('normalizes only top-level post write discriminators', () => {
    const body = {
      post_type: 'data_point',
      data_point_vertical: 'credit_card',
      title: 'A data_point label in ordinary text',
      structured_data: { result: 'approved', note: 'data_point is user data' },
    }
    expect(normalizeNativeExperiencePostBody(body)).toEqual({
      post_type: 'experience',
      experience_template_key: 'credit_card',
      title: 'A data_point label in ordinary text',
      structured_data: { result: 'approved', note: 'data_point is user data' },
    })
    expect(body.post_type).toBe('data_point')
    expect(normalizeNativeExperiencePostBody(null)).toBeNull()
    expect(normalizeNativeExperiencePostBody(['data_point'])).toEqual(['data_point'])
    expect(
      normalizeNativeExperiencePostBody({
        post_type: 'experience',
        experience_template_key: 'bank_account',
        data_point_vertical: 'credit_card',
      }),
    ).toEqual({ post_type: 'experience', experience_template_key: 'bank_account' })
  })

  it('restores legacy response names only on known post fields', () => {
    expect(nativeExperiencePostResponse({ id: 'p1', post_type: 'experience' })).toEqual({
      id: 'p1',
      post_type: 'data_point',
    })
    expect(
      nativeExperiencePostsRecord({
        p1: {
          post_type: 'experience',
          experience_template_key: 'credit_card',
          title: 'Experience',
          structured_data: { note: 'experience_template_key is user data' },
        },
      }),
    ).toEqual({
      p1: {
        post_type: 'data_point',
        data_point_vertical: 'credit_card',
        title: 'Experience',
        structured_data: {
          note: 'experience_template_key is user data',
          vertical: 'credit_card',
          schema_version: 1,
        },
      },
    })
    expect(nativeExperiencePostResponse(null)).toBeNull()
    expect(nativeExperiencePostResponse({ post_type: 'review' })).toEqual({
      post_type: 'review',
    })
    expect(
      nativeExperiencePostResponse({ markdown: 'experience', structured_data: { result: 'ok' } }),
    ).toEqual({ markdown: 'experience', structured_data: { result: 'ok' } })
  })
})
