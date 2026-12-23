import { describe, expect, it } from 'vitest'
import { isSupportedInboundActivity } from './supported-activities.mts'

const actor = 'https://remote.example/users/alice'
const activity = (type: string, object: unknown) => ({ id: `${actor}#1`, type, actor, object })

describe('isSupportedInboundActivity', () => {
  it.each([
    ['a follow', activity('Follow', 'https://voucha.example/ap/users/1')],
    ['an unfollow', activity('Undo', { id: `${actor}#follow`, type: 'Follow' })],
    ['an account deletion', activity('Delete', actor)],
    ['an account deletion sent as an object', activity('Delete', { id: actor, type: 'Person' })],
  ])('accepts %s', (_, value) => {
    expect(isSupportedInboundActivity(value)).toBe(true)
  })

  it.each([
    ['a post', activity('Create', { type: 'Note' })],
    ['a like', activity('Like', 'https://voucha.example/ap/posts/1')],
    ['an undone like', activity('Undo', { id: `${actor}#like`, type: 'Like' })],
    ['a deleted post', activity('Delete', `${actor}/statuses/1`)],
    ['the deletion of another account', activity('Delete', 'https://remote.example/users/bob')],
  ])('ignores %s', (_, value) => {
    expect(isSupportedInboundActivity(value)).toBe(false)
  })
})
