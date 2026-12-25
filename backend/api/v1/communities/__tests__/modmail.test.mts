import { openModmailThread } from '@services/modmail'
import { describe, it, expect, beforeAll } from 'vitest'
import { measureRequest } from '@voucha/test-helpers/api/request-query-profile'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  getTestConversationParticipants,
  hardDeleteTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import type { Community } from '@services/communities/types'
import { encodeCursor } from '@modules/pagination'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

type ModmailReadResource = 'thread' | 'messages'

async function openMemberModmailThread(
  member: PrivateUser,
  communitySlug: string,
): Promise<string> {
  const request = createRequest()
  await request.authenticateAs(member)
  const response = await request
    .post(`/api/v1/communities/${communitySlug}/modmail`)
    .send({})
    .expect(201)
  return response.body.thread.id as string
}

async function readModmail(
  communitySlug: string,
  threadId: string,
  resource: ModmailReadResource,
  user?: PrivateUser,
) {
  const request = createRequest()
  if (user) await request.authenticateAs(user)
  const suffix = resource === 'messages' ? '/messages' : ''
  return request.get(`/api/v1/communities/${communitySlug}/modmail/${threadId}${suffix}`)
}

describe('modmail API', () => {
  let owner: PrivateUser
  let mod: PrivateUser
  let member: PrivateUser
  let anon: PrivateUser
  let community: Community

  beforeAll(async () => {
    ;[owner, mod, member, anon] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    community = await insertTestCommunity({ createdById: owner.id })
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId: community.id, userId: mod.id, role: 'moderator' }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id, role: 'member' }),
    ])
  })

  describe('GET /api/v1/communities/:idOrSlug/modmail', () => {
    it('returns mod inbox for owner', async () => {
      const request = createRequest()
      await request.authenticateAs(owner)
      const response = await request
        .get(`/api/v1/communities/${community.slug}/modmail`)
        .expect(200)
      expect(response.body).toHaveProperty('results')
      expect(Array.isArray(response.body.results)).toBe(true)
    })

    it('returns mod inbox for moderator', async () => {
      const request = createRequest()
      await request.authenticateAs(mod)
      const response = await request
        .get(`/api/v1/communities/${community.slug}/modmail`)
        .expect(200)
      expect(response.body).toHaveProperty('results')
    })

    it('includes a subject thread before the moderator becomes a participant', async () => {
      const subject = await createTestUser()
      await insertTestCommunityMember({ communityId: community.id, userId: subject.id })
      const { id: threadId } = await openModmailThread(subject.id, community.id, subject.id)

      expect(await getTestConversationParticipants(threadId)).toEqual([
        expect.objectContaining({ user_id: subject.id, role: 'member' }),
      ])

      const { id: otherThreadId } = await openModmailThread(member.id, community.id, member.id)
      const request = createRequest()
      await request.authenticateAs(mod)
      const loadInbox = () =>
        measureRequest(async id =>
          request
            .get(`/api/v1/communities/${community.slug}/modmail`)
            .set('x-test-profile', id)
            .expect(200)
            .expect(response => {
              expect(response.body.results).toEqual(
                expect.arrayContaining([
                  expect.objectContaining({ id: threadId, subject_username: subject.username }),
                  expect.objectContaining({ id: otherThreadId, subject_username: member.username }),
                ]),
              )
            }),
        )
      const cold = await settleCacheFills(loadInbox)
      const warm = await loadInbox()
      expect(cold.annotations.filter(name => name === 'getPublicUsersByAnyBatch')).toHaveLength(1)
      expect(warm.annotations).not.toContain('getPublicUsersByAnyBatch')
    })

    it('distinguishes an unnamed member from a deleted one', async () => {
      const subject = await createTestUser({ noUsername: true })
      await insertTestCommunityMember({ communityId: community.id, userId: subject.id })
      const { id } = await openModmailThread(subject.id, community.id, subject.id)
      const active = await readModmail(community.slug, id, 'thread', mod)
      expect(active.body.thread).toMatchObject({
        subject_user_id: subject.id,
        subject_username: null,
        subject_deleted: false,
      })
      await deleteUserForTest(subject, subject)
      const deleted = await readModmail(community.slug, id, 'thread', mod)
      expect(deleted.body.thread).toMatchObject({
        subject_user_id: subject.id,
        subject_username: null,
        subject_deleted: true,
      })
    })

    it('keeps a purged subject thread with null user ids', async () => {
      const subject = await createTestUser()
      await insertTestCommunityMember({ communityId: community.id, userId: subject.id })
      const { id } = await openModmailThread(subject.id, community.id, subject.id)
      await hardDeleteTestUser(subject.id)
      const response = await readModmail(community.slug, id, 'thread', mod)
      expect(response.body.thread).toMatchObject({
        subject_user_id: null,
        subject_username: null,
        subject_deleted: false,
        created_by_id: null,
      })
    })

    it('returns member own threads for a regular member', async () => {
      const request = createRequest()
      await request.authenticateAs(member)
      const response = await request
        .get(`/api/v1/communities/${community.slug}/modmail`)
        .expect(200)
      expect(response.body).toHaveProperty('results')
    })

    it('returns 403 for non-member', async () => {
      const request = createRequest()
      await request.authenticateAs(anon)
      await request.get(`/api/v1/communities/${community.slug}/modmail`).expect(403)
    })

    it('returns 400 for an invalid after cursor', async () => {
      const request = createRequest()
      await request.authenticateAs(owner)
      await request.get(`/api/v1/communities/${community.slug}/modmail?after=invalid`).expect(400)
    })

    it('accepts a valid after cursor and returns 200', async () => {
      const cursor = encodeCursor({
        timestamp: '2020-01-01T00:00:00.000000Z',
        id: '00000000-0000-7000-8000-000000000001',
      })
      const request = createRequest()
      await request.authenticateAs(owner)
      const response = await request
        .get(`/api/v1/communities/${community.slug}/modmail?after=${encodeURIComponent(cursor)}`)
        .expect(200)
      expect(Array.isArray(response.body.results)).toBe(true)
    })

    it('accepts a valid cursor for a member (own threads path)', async () => {
      const cursor = encodeCursor({
        timestamp: '2020-01-01T00:00:00.000000Z',
        id: '00000000-0000-7000-8000-000000000001',
      })
      const request = createRequest()
      await request.authenticateAs(member)
      const response = await request
        .get(`/api/v1/communities/${community.slug}/modmail?after=${encodeURIComponent(cursor)}`)
        .expect(200)
      expect(Array.isArray(response.body.results)).toBe(true)
    })
  })

  describe('POST /api/v1/communities/:idOrSlug/modmail', () => {
    it('creates a modmail thread for a member', async () => {
      const request = createRequest()
      await request.authenticateAs(member)
      const response = await request
        .post(`/api/v1/communities/${community.slug}/modmail`)
        .send({})
        .expect(201)
      expect(response.body.thread).toHaveProperty('id')
      expect(response.body.thread.channel_type).toBe('modmail')
    })

    it('creates a modmail thread for a mod (opens as subject for self)', async () => {
      const request = createRequest()
      await request.authenticateAs(mod)
      const response = await request
        .post(`/api/v1/communities/${community.slug}/modmail`)
        .send({})
        .expect(201)
      expect(response.body.thread).toHaveProperty('id')
      expect(response.body.thread.channel_type).toBe('modmail')
    })

    it('allows mod to open a thread on behalf of a subject user', async () => {
      const request = createRequest()
      await request.authenticateAs(mod)
      const response = await request
        .post(`/api/v1/communities/${community.slug}/modmail`)
        .send({ subject_user_id: member.id })
        .expect(201)
      expect(response.body.thread.subject_user_id).toBe(member.id)
    })

    it('returns 403 for non-member', async () => {
      const request = createRequest()
      await request.authenticateAs(anon)
      await request.post(`/api/v1/communities/${community.slug}/modmail`).send({}).expect(403)
    })
  })

  describe('GET /api/v1/communities/:idOrSlug/modmail/:conversationId', () => {
    let threadId: string

    beforeAll(async () => {
      threadId = await openMemberModmailThread(member, community.slug)
    })

    it('returns 401 for anonymous requests', async () => {
      const response = await readModmail(community.slug, threadId, 'thread')
      expect(response.status).toBe(401)
    })

    it('returns the thread for the subject user', async () => {
      const response = await readModmail(community.slug, threadId, 'thread', member)
      expect(response.status).toBe(200)
      expect(response.body.thread).toHaveProperty('id', threadId)
    })

    it('returns the thread for a mod', async () => {
      const response = await readModmail(community.slug, threadId, 'thread', mod)
      expect(response.status).toBe(200)
      expect(response.body.thread.id).toBe(threadId)
    })

    it('returns 403 for a non-participant non-mod', async () => {
      const response = await readModmail(community.slug, threadId, 'thread', anon)
      expect(response.status).toBe(403)
    })

    it('returns 404 when thread is not in the community', async () => {
      const otherCommunity = await insertTestCommunity({ createdById: owner.id })
      await insertTestCommunityMember({
        communityId: otherCommunity.id,
        userId: owner.id,
        role: 'owner',
      })
      const response = await readModmail(otherCommunity.slug, threadId, 'thread', mod)
      expect(response.status).toBe(404)
    })
  })
})
