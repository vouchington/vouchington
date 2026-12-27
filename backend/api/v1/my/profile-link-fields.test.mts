import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestProfileLink } from '@voucha/test-helpers/entities/profile-links'
import type { PrivateUser } from '@services/users/types'

describe('profile link fields', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('refuses a link label or handle over 255 characters on create and update', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const created = await request
      .post('/api/v1/my/profile/links')
      .send({ link_type: 'url', url: 'https://label.example.com', name: 'n'.repeat(255) })
      .expect(201)
    const path = `/api/v1/my/profile/links/${created.body.profile_link.id}`
    const tooLong = 'n'.repeat(256)

    for (const [send, message] of [
      [
        request
          .post('/api/v1/my/profile/links')
          .send({ link_type: 'url', url: 'https://label.example.com', name: tooLong }),
        'name must be 255 characters or fewer',
      ],
      [
        request.post('/api/v1/my/profile/links').send({ link_type: 'github', handle: tooLong }),
        'handle must be 255 characters or fewer',
      ],
      [request.patch(path).send({ name: tooLong }), 'name must be 255 characters or fewer'],
    ] as const) {
      const response = await send.expect(422)
      expect(response.body.message).toBe(message)
    }
  })

  it('drops spaces around a link label and handle, and removes an empty label', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const created = await request
      .post('/api/v1/my/profile/links')
      .send({ link_type: 'github', handle: ' octocat ', name: ' My code ' })
      .expect(201)
    expect(created.body.profile_link).toMatchObject({ handle: 'octocat', name: 'My code' })
    const path = `/api/v1/my/profile/links/${created.body.profile_link.id}`

    const cleared = await request.patch(path).send({ name: null }).expect(200)
    expect(cleared.body.profile_link).toMatchObject({ handle: 'octocat', name: null })
    const blank = await request.patch(path).send({ handle: ' hubot ', name: '  ' }).expect(200)
    expect(blank.body.profile_link).toMatchObject({ handle: 'hubot', name: null })
  })

  it('accepts a handle with dots, drops its leading @, and refuses one that is not a username', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const created = await request
      .post('/api/v1/my/profile/links')
      .send({ link_type: 'instagram', handle: '@ana.gomez' })
      .expect(201)
    expect(created.body.profile_link.handle).toBe('ana.gomez')
    const path = `/api/v1/my/profile/links/${created.body.profile_link.id}`

    for (const handle of ['instagram.com/ana', 'ana gomez', '..', '@@ana']) {
      const refused = await request.patch(path).send({ handle }).expect(400)
      expect(refused.body.code).toBe('PROFILE_LINK_HANDLE_INVALID')
    }
    const kept = await request.patch(path).send({}).expect(200)
    expect(kept.body.profile_link.handle).toBe('ana.gomez')
  })

  it('refuses a platform link without a handle on create and update', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const refusal = {
      message: 'handle is required for a platform link',
      code: 'PROFILE_LINK_HANDLE_INVALID',
    }
    const missing = await request
      .post('/api/v1/my/profile/links')
      .send({ link_type: 'github', name: 'My code' })
      .expect(400)
    expect(missing.body).toMatchObject(refusal)

    const created = await request
      .post('/api/v1/my/profile/links')
      .send({ link_type: 'github', handle: 'octocat' })
      .expect(201)
    const path = `/api/v1/my/profile/links/${created.body.profile_link.id}`
    const cleared = await request.patch(path).send({ handle: '@', name: 'Changed' }).expect(400)
    expect(cleared.body).toMatchObject(refusal)
    const kept = await request.patch(path).send({}).expect(200)
    expect(kept.body.profile_link).toMatchObject({ handle: 'octocat', name: null })
  })

  it('refuses another change to a platform link that has no handle until it gets one', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    // The API no longer creates a platform link without a handle, so insert one.
    const linkId = await insertTestProfileLink(user.id, { name: 'My code', linkType: 'github' })
    const path = `/api/v1/my/profile/links/${linkId}`

    const refused = await request.patch(path).send({ name: 'Changed' }).expect(400)
    expect(refused.body.code).toBe('PROFILE_LINK_HANDLE_INVALID')
    const fixed = await request.patch(path).send({ name: 'Changed', handle: 'octocat' }).expect(200)
    expect(fixed.body.profile_link).toMatchObject({ handle: 'octocat', name: 'Changed' })
  })

  it('refuses to remove the address of a url link, but not of a platform link', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const web = await request
      .post('/api/v1/my/profile/links')
      .send({ link_type: 'url', url: 'https://keep.example.com', name: 'Keep' })
      .expect(201)
    const path = `/api/v1/my/profile/links/${web.body.profile_link.id}`
    const refused = await request.patch(path).send({ url: null, name: 'Changed' }).expect(400)
    expect(refused.body.message).toBe('url is required for link_type url')
    const kept = await request.patch(path).send({}).expect(200)
    expect(kept.body.profile_link).toMatchObject({ url: 'https://keep.example.com/', name: 'Keep' })

    const platform = await request
      .post('/api/v1/my/profile/links')
      .send({ link_type: 'github', handle: 'octocat', url: 'https://github.com/octocat' })
      .expect(201)
    const cleared = await request
      .patch(`/api/v1/my/profile/links/${platform.body.profile_link.id}`)
      .send({ url: null })
      .expect(200)
    expect(cleared.body.profile_link).toMatchObject({ handle: 'octocat', url: null })
  })
  it.each(['http://192.168.1.1/', 'http://printer.local/'])(
    'refuses %s, which is not a public address',
    async url => {
      const request = createRequest()
      await request.authenticateAs(user)
      const web = await request
        .post('/api/v1/my/profile/links')
        .send({ link_type: 'url', url: 'https://public.example.com' })
        .expect(201)
      const path = `/api/v1/my/profile/links/${web.body.profile_link.id}`
      const refused = await request.patch(path).send({ url }).expect(400)
      expect(refused.body.message).toBe('url must be a public web address')
      const kept = await request.patch(path).send({}).expect(200)
      expect(kept.body.profile_link.url).toBe('https://public.example.com/')
      await request.post('/api/v1/my/profile/links').send({ link_type: 'url', url }).expect(400)
    },
  )
})
