import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestPost, createTestUser } from '@voucha/test-helpers'
import { insertTestProfileLink } from '@voucha/test-helpers/entities/profile-links'

describe('profile links on public pages', () => {
  it('shows an edit on the profile and post detail that already served the links', async () => {
    const [owner, viewer] = await Promise.all([createTestUser(), createTestUser()])
    const linkId = await insertTestProfileLink(owner.id, { name: 'before' })
    const post = await createTestPost({ user: owner, post_type: 'discussion' })
    const editor = createRequest()
    await editor.authenticateAs(owner)
    const reader = createRequest()
    await reader.authenticateAs(viewer)

    const shownNames = async () => {
      const [profile, detail] = await Promise.all([
        reader.get(`/api/v1/users/${owner.username}`).expect(200),
        reader.get(`/api/v1/posts/${post.id}`).expect(200),
      ])
      return [profile.body.profile_links[0].name, detail.body.author_aside.profile_links[0].name]
    }
    expect(await shownNames()).toEqual(['before', 'before'])

    await editor
      .patch(`/api/v1/my/profile/links/${linkId}`)
      .send({ name: 'after', url: 'https://example.com/profile-links-cache' })
      .expect(200)

    expect(await shownNames()).toEqual(['after', 'after'])
  })
})
