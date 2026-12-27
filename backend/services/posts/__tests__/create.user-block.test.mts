import { describe, expect, it } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createPost } from '../create.mts'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { upsertEntityRelation } from '@services/entity-relations/upsert'

const block = getEntityRelationMetadataOrThrow({
  subjectType: 'user',
  predicate: 'block',
  objectType: 'user',
})

describe('user blocks', () => {
  it('checks only the named direct parent, including nested comments', async () => {
    const [author, reader, other] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const post = (anonymous: boolean) =>
      createPost(author, WEB_PROVENANCE, {
        title: 'A public discussion',
        markdown: 'Opening question',
        post_type: 'discussion',
        broadcast: 'everyone',
        privacy: 'public',
        is_anonymous: anonymous,
      })
    const reply = (user: typeof reader, parent: string, anonymous = false) =>
      createPost(user, WEB_PROVENANCE, {
        markdown: 'My answer',
        post_type: 'comment',
        parent_post_id: parent,
        is_anonymous: anonymous,
      })
    const root = await post(false)
    const comment = await reply(author, root.id)
    const sibling = await reply(other, root.id)
    const anonymousPost = await post(true)
    const anonymousComment = await reply(author, root.id, true)
    await upsertEntityRelation(author, block, author, [reader])
    for (const parent of [root, comment]) {
      await expect(reply(reader, parent.id)).rejects.toMatchObject({
        status: 403,
        code: 'USER_REPLY_BLOCKED',
      })
    }
    for (const parent of [sibling, anonymousPost, anonymousComment]) {
      expect(await reply(reader, parent.id)).toMatchObject({ parent_post_id: parent.id })
    }
  })
})
