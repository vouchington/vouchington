import { describe, expect, it } from 'vitest'
import { createTestUserDirect, blockUser, muteUser } from '@voucha/test-helpers'
import { getCommentFoldReasons } from './comment-fold-reasons.mts'

describe('getCommentFoldReasons', () => {
  it('prefers a block over a mute and ignores incoming and off-page relations', async () => {
    const [reader, both, muted, incoming, outside] = await Promise.all([
      createTestUserDirect(),
      createTestUserDirect(),
      createTestUserDirect(),
      createTestUserDirect(),
      createTestUserDirect(),
    ])
    await muteUser(reader, both)
    await blockUser(reader, both)
    await muteUser(reader, muted)
    await blockUser(incoming, reader)
    await blockUser(reader, outside)
    const comments = [both, muted, incoming].map(user => ({
      id: crypto.randomUUID(),
      created_by_id: user.id,
      is_anonymous: false,
    }))
    const anonymous = { id: crypto.randomUUID(), created_by_id: both.id, is_anonymous: true }
    const reasons = await getCommentFoldReasons(reader.id, [...comments, anonymous], null)
    expect(reasons).toEqual(
      new Map([
        [comments[0]!.id, 'blocked'],
        [comments[1]!.id, 'muted'],
      ]),
    )
    expect(await getCommentFoldReasons(reader.id, [anonymous], null)).toEqual(new Map())
    expect(await getCommentFoldReasons(reader.id, comments, 'owner')).toEqual(new Map())
  })
})
