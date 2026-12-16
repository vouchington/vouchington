import { raceClassifierClaimWithAccessLoss } from '@voucha/test-helpers/data-stores/psql/classifier-slot-race'
import { describe, expect, it, onTestFinished } from 'vitest'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import {
  createTestMembership,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import {
  archiveTestCommunity,
  unarchiveTestCommunity,
} from '@voucha/test-helpers/entities/community-archive'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'

async function setupModerator(enabled: boolean) {
  await moderatorEvalsConfig.waitForInitialization()
  onTestFinished(
    overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled, plus_slots: 1 }),
  )
  const moderator = await createTestUser()
  const community = await insertTestCommunity({ createdById: moderator.id })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: moderator.id,
    role: 'owner',
  })
  const request = createRequest()
  await request.authenticateAs(moderator)
  return {
    request,
    moderator,
    community,
    path: `/api/v1/communities/${community.slug}/classifier-slot`,
  }
}

describe('community classifier slot', () => {
  it('hides the slot and rejects both writes when moderator evals are off', async () => {
    const { request, path } = await setupModerator(false)
    expect((await request.get(path).expect(200)).body).toEqual({ classifier_slot: null })
    await request.put(path).send({}).expect(404)
    await request.delete(path).expect(404)
  })

  it('requires moderation access even for readers and paid members', async () => {
    const { community, path } = await setupModerator(true)
    const member = await createTestUser()
    await createTestMembership({ user_id: member.id, plan: 'pro' })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: member.id,
      role: 'member',
    })
    const request = createRequest()
    await request.get(path).expect(401)
    await request.authenticateAs(member)
    await request.get(path).expect(403)
    await request.put(path).send({}).expect(403)
    await request.delete(path).expect(403)
  })

  it('does not let platform administrators sponsor communities they do not moderate', async () => {
    const { path } = await setupModerator(true)
    const admin = await createTestUser({ administrator: true })
    await createTestMembership({ user_id: admin.id, plan: 'plus' })
    const request = createRequest()
    await request.authenticateAs(admin)
    expect((await request.get(path).expect(200)).body).toEqual({ classifier_slot: null })
    await request.put(path).send({}).expect(403)
    await request.delete(path).expect(403)
  })

  it('explains why a moderator cannot spend a slot without a membership', async () => {
    const { request, path } = await setupModerator(true)
    const response = await request.get(path).expect(200)
    expect(response.body.classifier_slot).toMatchObject({
      can_claim: false,
      can_move: false,
      can_release: false,
      blocked_reason: 'membership_required',
    })
    await request.put(path).send({}).expect(403)
  })

  it('keeps an owned slot paused when reclaimed after a downgrade', async () => {
    const { request, moderator, path } = await setupModerator(true)
    await createTestMembership({ user_id: moderator.id, plan: 'pro' })
    const first = await insertTestCommunity({ createdById: moderator.id })
    await insertTestCommunityMember({ communityId: first.id, userId: moderator.id, role: 'owner' })
    const source = `/api/v1/communities/${first.slug}/classifier-slot`
    await request.put(source).send({}).expect(200)
    const middle = await insertTestCommunity({ createdById: moderator.id })
    await insertTestCommunityMember({ communityId: middle.id, userId: moderator.id, role: 'owner' })
    await request.put(`/api/v1/communities/${middle.slug}/classifier-slot`).send({}).expect(200)
    await request.put(path).send({}).expect(200)
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { pro_slots: 1 }))
    const blocked = await request.put(path).send({}).expect(409)
    expect(blocked.body.code).toBe('CLASSIFIER_SLOT_PAUSED')
    expect((await request.get(path).expect(200)).body.classifier_slot).toMatchObject({
      owned: true,
      active: false,
      used: 3,
      limit: 1,
      move_sources: [{ slug: first.slug }],
    })
    await request.delete(source).expect(200)
    expect((await request.get(path).expect(200)).body.classifier_slot).toMatchObject({
      owned: true,
      active: false,
      used: 2,
      move_sources: [{ slug: middle.slug }],
    })
  })

  it('claims, moves at capacity, and releases only the viewer’s own slot', async () => {
    const { request, path, moderator, community } = await setupModerator(true)
    await createTestMembership({ user_id: moderator.id, plan: 'plus' })
    const owner = await createTestUser()
    const target = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: target.id, userId: owner.id, role: 'owner' })
    await insertTestCommunityMember({
      communityId: target.id,
      userId: moderator.id,
      role: 'moderator',
    })
    const destination = `/api/v1/communities/${target.slug}/classifier-slot`
    await request.put(path).send({ from_community_slug: '' }).expect(422)
    const claim = await request.put(path).send({}).expect(200)
    expect(claim.body.classifier_slot).toMatchObject({
      active: true,
      owned: true,
      can_release: true,
    })
    const available = await request.get(destination).expect(200)
    expect(available.body.classifier_slot).toMatchObject({
      used: 1,
      limit: 1,
      can_claim: false,
      blocked_reason: 'limit_reached',
      can_move: true,
      move_sources: [{ slug: community.slug, name: community.name }],
    })
    await archiveTestCommunity({ communityId: community.id, archivedById: moderator.id })
    const blocked = await request.put(destination).send({}).expect(409)
    expect(blocked.body.code).toBe('CLASSIFIER_SLOT_LIMIT_REACHED')
    expect((await request.get(destination).expect(200)).body.classifier_slot).toMatchObject({
      used: 1,
      can_claim: false,
      can_move: false,
      blocked_reason: 'limit_reached',
      move_sources: [],
    })
    await unarchiveTestCommunity(community.id)
    await request.put(destination).send({ from_community_slug: target.slug }).expect(409)
    const moved = await request
      .put(destination)
      .send({ from_community_slug: community.slug })
      .expect(200)
    expect(moved.body.classifier_slot).toEqual({
      active: true,
      owned: true,
      limit: 1,
      used: 1,
      can_claim: false,
      can_move: false,
      can_release: true,
      blocked_reason: null,
      move_sources: [],
    })
    expect((await request.get(path).expect(200)).body.classifier_slot.active).toBe(false)

    const other = createRequest()
    await other.authenticateAs(owner)
    const occupied = await other.get(destination).expect(200)
    expect(occupied.body.classifier_slot).toMatchObject({
      can_release: false,
      blocked_reason: 'already_active',
      owned: false,
    })
    await other.delete(destination).expect(409)
    const released = await request.delete(destination).expect(200)
    expect(released.body.classifier_slot).toMatchObject({ active: false, used: 0, can_claim: true })
  })
})

describe('automatic classifier slot release', () => {
  it.each(['archive', 'delete'] as const)(
    'rejects an in-flight claim when %s commits before its insert',
    async trigger => {
      const { moderator, community, path, request } = await setupModerator(true)
      await createTestMembership({ user_id: moderator.id, plan: 'plus' })
      const base = `/api/v1/communities/${community.slug}`
      const destination = await insertTestCommunity({ createdById: moderator.id })
      await insertTestCommunityMember({
        communityId: destination.id,
        userId: moderator.id,
        role: 'owner',
      })
      const available = `/api/v1/communities/${destination.slug}/classifier-slot`
      const owner = createRequest()
      await owner.authenticateAs(moderator)
      const response = await raceClassifierClaimWithAccessLoss(
        community.id,
        moderator.id,
        async () => request.put(path).send({}),
        async () => {
          if (trigger === 'delete') await owner.delete(base).expect(204)
          else await owner.patch(base).send({ archive: true }).expect(200)
        },
      )
      if (trigger === 'archive') await owner.patch(base).send({ archive: false }).expect(200)
      expect((await request.get(available).expect(200)).body.classifier_slot).toMatchObject({
        owned: false,
        used: 0,
        can_claim: true,
      })
      expect(response.status).toBe(403)
      await request.put(available).send({}).expect(200)
    },
  )

  it.each(['archive', 'remove', 'demote', 'leave', 'ban'] as const)(
    'returns capacity after %s and preserves unrelated allocations',
    async trigger => {
      const { moderator, request, path } = await setupModerator(true)
      await createTestMembership({ user_id: moderator.id, plan: 'plus' })
      const owner = await createTestUser()
      const other = createRequest()
      await other.authenticateAs(owner)
      await createTestMembership({ user_id: owner.id, plan: 'plus' })
      const unrelated = await insertTestCommunity({ createdById: owner.id })
      await insertTestCommunityMember({
        communityId: unrelated.id,
        userId: owner.id,
        role: 'owner',
      })
      const unrelatedSlot = `/api/v1/communities/${unrelated.slug}/classifier-slot`
      await other.put(unrelatedSlot).send({}).expect(200)

      const target = await insertTestCommunity({ createdById: owner.id })
      await insertTestCommunityMember({ communityId: target.id, userId: owner.id, role: 'owner' })
      await insertTestCommunityMember({
        communityId: target.id,
        userId: moderator.id,
        role: 'moderator',
      })
      const base = `/api/v1/communities/${target.slug}`
      const member = `${base}/members/${moderator.id}`
      const slot = `${base}/classifier-slot`
      await request.put(slot).send({}).expect(200)
      await request.put(path).send({}).expect(409)

      const peer = await createTestUser()
      await insertTestCommunityMember({
        communityId: target.id,
        userId: peer.id,
        role: 'moderator',
      })
      await other.delete(`${base}/members/${peer.id}`).expect(204)
      expect((await request.get(slot).expect(200)).body.classifier_slot).toMatchObject({
        owned: true,
        active: true,
      })

      switch (trigger) {
        case 'archive':
          await other.patch(base).send({ archive: true }).expect(200)
          break
        case 'remove':
          await other.delete(member).expect(204)
          break
        case 'demote':
          await other.patch(member).send({ role: 'member' }).expect(204)
          break
        case 'leave':
          await request.delete(`${base}/members`).expect(204)
          break
        case 'ban':
          await other.post(`${base}/bans`).send({ user_id: moderator.id }).expect(201)
          break
      }

      expect((await request.get(path).expect(200)).body.classifier_slot).toMatchObject({
        used: 0,
        can_claim: true,
      })
      if (trigger === 'archive') await other.patch(base).send({ archive: false }).expect(200)
      if (trigger === 'demote') await other.patch(member).send({ role: 'moderator' }).expect(204)
      expect((await other.get(slot).expect(200)).body.classifier_slot.active).toBe(false)
      await request.put(path).send({}).expect(200)
      expect((await other.get(unrelatedSlot).expect(200)).body.classifier_slot).toMatchObject({
        owned: true,
        active: true,
        used: 1,
      })
    },
  )
})
