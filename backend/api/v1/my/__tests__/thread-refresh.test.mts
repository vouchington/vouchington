import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  setTestUserDirectMessagesAudience,
} from '@voucha/test-helpers'
import { measureRequest } from '@voucha/test-helpers/api/request-query-profile'
import { createRequest } from '@voucha/test-helpers/api/server'
import { encodeCursor } from '@modules/pagination'

async function setupThread(kind: string) {
  const [member, owner] = await Promise.all([createTestUser(), createTestUser()])
  const request = createRequest()
  await request.authenticateAs(member)
  if (kind === 'DM') {
    await setTestUserDirectMessagesAudience(owner.id, 'everyone')
    const response = await request
      .post('/api/v1/my/messages')
      .send({ user_id: owner.id })
      .expect(201)
    return { request, path: `/api/v1/my/messages/${response.body.conversation.id}/messages` }
  }
  const community = await insertTestCommunity({ createdById: owner.id })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({ communityId: community.id, userId: member.id, role: 'member' })
  const inbox = `/api/v1/communities/${community.slug}/modmail`
  const response = await request.post(inbox).send({}).expect(201)
  const thread = `${inbox}/${response.body.thread.id}`
  const moderator = createRequest()
  await moderator.authenticateAs(owner)
  await moderator.post(`${thread}/messages`).send({ text: 'Answer' }).expect(201)
  if (kind === 'resolution conflict') {
    await moderator.patch(thread).send({ resolved: true }).expect(200)
  }
  return { request, path: `${thread}/messages` }
}

describe('thread message read routing', () => {
  it.each(['DM', 'modmail', 'resolution conflict'])(
    'only the %s refresh reads messages from primary',
    async kind => {
      const { request, path } = await setupThread(kind)
      const conflict = kind === 'resolution conflict'
      await request
        .post(path)
        .send({ text: 'Draft' })
        .expect(conflict ? 409 : 201)
      const latest = await request.get(path).expect(200)
      const cursor = encodeURIComponent(encodeCursor({ id: latest.body.results[0].id }))
      // measureRequest installs observePostgresReadRoutingForTest inside the HTTP handler.
      const profile = (suffix: string) =>
        measureRequest(
          async id =>
            request
              .get(path + suffix)
              .set('x-test-profile', id)
              .expect(200),
          true,
        )
      const ordinary = await profile('')
      const history = await profile(`?after=${cursor}`)
      const flaggedHistory = await profile(`?after=${cursor}&consistency=primary`)
      expect(flaggedHistory.primary).toBe(history.primary)
      const refresh = await profile('?consistency=primary')
      expect(history.primary).toBe(ordinary.primary)
      expect(history.replica).toBeGreaterThan(0)
      expect(refresh.primary).toBe(ordinary.primary! + 1)
      expect(refresh.replica).toBe(history.replica! - 1)
      await request.get(`${path}?consistency=replica`).expect(422)
    },
  )
})
