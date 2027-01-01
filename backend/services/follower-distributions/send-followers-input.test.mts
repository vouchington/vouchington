import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { userProductLimitsConfig } from '@services/user-product-limits'
import { parseSendFollowersInput } from './send-followers-input.mts'

describe('parseSendFollowersInput', () => {
  it('defaults to 500 characters and permits raising the limit to 2,000', () => {
    const parse = (length: number) =>
      parseSendFollowersInput({ audience: 'all_followers', note: '😃'.repeat(length) })
    expect(parse(500).note).toBe('😃'.repeat(500))
    expect(() => parse(501)).toThrow('500 characters')
    onTestFinished(
      overrideDynamicConfigFieldsForTest(userProductLimitsConfig, {
        follower_distribution_note_max: 2_000,
      }),
    )
    expect(parse(2_000).note).toBe('😃'.repeat(2_000))
    expect(() => parse(2_001)).toThrow('2000 characters')
  })

  it('limits plain-text notes by Unicode characters', () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(userProductLimitsConfig, {
        follower_distribution_note_max: 2,
      }),
    )
    const parse = (note: unknown) => parseSendFollowersInput({ audience: 'all_followers', note })
    expect(parse('😃!').note).toBe('😃!')
    expect(() => parse('abc')).toThrow('2 characters')
    // The limit applies to the trimmed text that is stored.
    expect(parse(' \n😃!\t ').note).toBe('😃!')
    expect(() => parse(' abc ')).toThrow('2 characters')
    expect(() => parse(' ')).toThrow('Enter a note')
    expect(() => parse(false)).toThrow('Enter a note')
  })
  it('accepts all followers sends', () => {
    expect(parseSendFollowersInput({ audience: 'all_followers' })).toEqual({
      audience: 'all_followers',
    })
  })

  it('accepts selected recipients at the configured maximum', () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(userProductLimitsConfig, {
        follower_distribution_recipients_max: 3,
      }),
    )
    const recipientIds = Array.from(
      { length: 3 },
      (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    )

    expect(
      parseSendFollowersInput({
        audience: 'selected_followers',
        recipient_user_ids: recipientIds,
      }),
    ).toEqual({
      audience: 'selected_followers',
      recipient_user_ids: recipientIds,
    })
  })

  it('rejects selected recipients over the configured maximum', () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(userProductLimitsConfig, {
        follower_distribution_recipients_max: 3,
      }),
    )
    const recipientIds = Array.from(
      { length: 4 },
      (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    )

    expect(() =>
      parseSendFollowersInput({
        audience: 'selected_followers',
        recipient_user_ids: recipientIds,
      }),
    ).toThrow('at most 3 followers')
  })

  it('rejects non-UUID selected recipients', () => {
    expect(() =>
      parseSendFollowersInput({
        audience: 'selected_followers',
        recipient_user_ids: ['not-a-uuid'],
      }),
    ).toThrow('recipient_user_ids must contain valid UUIDs')
  })

  it('rejects an empty selected recipient list', () => {
    expect(() =>
      parseSendFollowersInput({ audience: 'selected_followers', recipient_user_ids: [] }),
    ).toThrow('recipient_user_ids must include at least one follower')
  })

  it('rejects duplicate selected recipients', () => {
    const recipientId = '00000000-0000-4000-8000-000000000001'
    expect(() =>
      parseSendFollowersInput({
        audience: 'selected_followers',
        recipient_user_ids: [recipientId, recipientId],
      }),
    ).toThrow('recipient_user_ids must not contain duplicates')
  })

  it('rejects recipient ids for all-followers sends', () => {
    expect(() =>
      parseSendFollowersInput({
        audience: 'all_followers',
        recipient_user_ids: ['00000000-0000-4000-8000-000000000001'],
      }),
    ).toThrow('Unexpected request fields')
  })

  it('rejects unexpected request fields', () => {
    expect(() =>
      parseSendFollowersInput({
        audience: 'selected_followers',
        recipient_user_ids: ['00000000-0000-4000-8000-000000000001'],
        ignored: true,
      }),
    ).toThrow('Unexpected request fields')
  })

  it.each([null, undefined, 'all_followers', 7])('rejects a non-object body: %s', body => {
    expect(() => parseSendFollowersInput(body)).toThrow('Invalid request body')
  })

  it.each([{}, { audience: 'everyone' }, { audience: null }])(
    'rejects an unknown or missing audience: %j',
    body => {
      expect(() => parseSendFollowersInput(body)).toThrow('Invalid audience')
    },
  )

  it.each([undefined, 'not-an-array', { 0: 'x' }])(
    'requires an array of selected recipients: %j',
    recipientUserIds => {
      expect(() =>
        parseSendFollowersInput({
          audience: 'selected_followers',
          recipient_user_ids: recipientUserIds,
        }),
      ).toThrow('recipient_user_ids is required for selected_followers')
    },
  )
})
