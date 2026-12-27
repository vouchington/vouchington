import { updateCommunity } from '@services/communities/update'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  blockUser,
  muteUser,
  updateUserUsername,
} from '@voucha/test-helpers'
import { createFollowNotification } from '@services/notifications/create-follow-notification'
import {
  hasNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '@services/notifications/mutations'
import { getUnreadNotificationsSummary, listNotifications } from '@services/notifications/list'
import { getCommunityMember } from '@services/communities/members/get'

async function setup() {
  const owner = await createTestUser()
  const recipient = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const sender = createRequest()
  await sender.authenticateAs(owner)
  const viewer = createRequest()
  await viewer.authenticateAs(recipient)
  async function send() {
    const response = await sender
      .post(`/api/v1/communities/${community.id}/invites`)
      .send({ username: recipient.username })
      .expect(201)
    return response.body.community_invite as { id: string; code: string }
  }
  async function notices() {
    return Object.values((await listNotifications(recipient.id)).notifications).filter(
      n => n.kind === 'community_invitation',
    )
  }
  return { owner, recipient, community, sender, viewer, send, notices }
}

const preview = '/api/v1/communities/invite-previews'
const decide = '/api/v1/communities/invite-decisions'

describe('community invitation recipient', () => {
  it('limits private previews and decisions to the recipient and retires the notice on acceptance', async () => {
    const { owner, recipient, community, sender, viewer, send, notices } = await setup()
    const invite = await send()
    const pending = await notices()
    expect(pending).toMatchObject([
      {
        target_path: `/communities/invite/id-${invite.id}`,
        params: { community: community.name, username: owner.username },
      },
    ])
    for (const token of [invite.code, `id-${invite.id}`]) {
      await sender.post(preview).send({ token }).expect(200, { name: null })
      await viewer.post(preview).send({ token }).expect(200, { name: community.name })
    }
    for (const decision of ['accept', 'decline']) {
      await sender.post(decide).send({ decision, invitation_id: invite.id }).expect(404)
    }
    await viewer
      .post(decide)
      .send({ decision: 'accept', invitation_id: invite.id })
      .expect(200, { community_id: community.id })
    expect(await getCommunityMember(community.id, recipient.id)).toMatchObject({ role: 'member' })
    expect(await hasNotification(recipient.id, pending[0]!.id)).toBe(false)
    expect(await notices()).toEqual([])
  })

  it('reads the current names for pending invitations', async () => {
    const { owner, community, send, notices } = await setup()
    await send()
    const username = `owner-${owner.id.slice(-12)}`
    const membership = await getCommunityMember(community.id, owner.id)
    await updateCommunity(owner, community.id, { name: 'Renamed group' }, membership)
    await updateUserUsername(owner.id, username)
    expect(await notices()).toMatchObject([{ params: { username, community: 'Renamed group' } }])
  })

  it('replaces a pending notice and removes it on decline or revocation', async () => {
    const { community, recipient, sender, viewer, send, notices } = await setup()
    const first = await send()
    const [original] = await notices()
    const second = await send()
    expect(await hasNotification(recipient.id, original!.id)).toBe(false)
    const [replacement] = await notices()
    expect(await notices()).toMatchObject([{ target_path: `/communities/invite/id-${second.id}` }])
    await viewer.post(decide).send({ decision: 'accept', invitation_id: first.id }).expect(404)
    await viewer
      .post(decide)
      .send({ decision: 'decline', invitation_id: second.id })
      .expect(200, { community_id: null })
    expect(await notices()).toEqual([])
    expect(await hasNotification(recipient.id, replacement!.id)).toBe(false)
    await viewer.post(decide).send({ decision: 'accept', invitation_id: second.id }).expect(404)
    const third = await send()
    const [revoked] = await notices()
    await sender.delete(`/api/v1/communities/${community.id}/invites/${third.id}`).expect(204)
    expect(await hasNotification(recipient.id, revoked!.id)).toBe(false)
    expect(await notices()).toEqual([])
  })

  it.each(['one', 'all'] as const)(
    'excludes muted invitations when marking %s read',
    async mode => {
      const { recipient, owner, send } = await setup()
      const follower = await createTestUser()
      const [follow] = await createFollowNotification(recipient.id, follower.id, follower.username)
      // The newer invitation is beyond the mark-all boundary and remains unread.
      await send()
      await muteUser(recipient, owner)
      expect((await getUnreadNotificationsSummary(recipient.id)).unread_count).toBe(1)
      const result =
        mode === 'one'
          ? await markNotificationRead(recipient.id, follow!.id)
          : await markAllNotificationsRead(recipient.id, follow!.id)
      expect(result?.unread_count).toBe(0)
    },
  )

  it('hides a pending notice when the recipient later mutes the sender', async () => {
    const { recipient, owner, send, notices } = await setup()
    await send()
    expect(await notices()).toHaveLength(1)
    await muteUser(recipient, owner)
    expect(await notices()).toEqual([])
    expect((await getUnreadNotificationsSummary(recipient.id)).unread_count).toBe(0)
  })

  it.each([blockUser, muteUser])('suppresses notifications for %s', async relation => {
    const { recipient, owner, send, notices } = await setup()
    await relation(recipient, owner)
    await send()
    expect(await notices()).toEqual([])
  })
})
