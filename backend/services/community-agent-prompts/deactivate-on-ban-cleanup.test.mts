import {
  beginTransaction,
  createTestUser,
  expireTestCommunityBans,
  getTestCommunityClassifierSlotHolder,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityBan,
  insertTestCommunityClassifierSlot,
  insertTestCommunityMember,
  listTestCommunityBanReconciliationIds,
} from '@voucha/test-helpers'
import { holdQueueAdmission } from '@voucha/test-helpers/queue-admission-hold'
import { interceptPostgresTransactionQueriesForTest } from '@voucha/test-helpers/injected-transaction-queries'
import { background } from '../../queues/background/queues.mts'
import { banUserFromCommunity } from '@services/communities/bans/create'
import { liftAllCommunityBans } from '@services/communities/bans/lift'
import { loadCommunityWithViewer } from '@services/communities/load-with-viewer'
import {
  processCommunityBanReconciliation,
  recordCommunityBanReconciliation,
} from '@services/communities/bans/reconcile-membership'
import { getCommunityMember } from '@services/communities/members/get'
import { joinCommunity } from '@services/communities/members/join'
import { leaveCommunity } from '@services/communities/members/leave'
import { updateMemberRole } from '@services/communities/members/update-role'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { deactivateCommunityPromptsForUser } from './deactivate-for-user.mts'
import { getCommunityAgentPrompt } from './get.mts'

// The cleanup after a ban lives in @services/communities, which cannot import this package, so the
// prompt side of it is asserted here, like the membership changes in
// deactivate-on-membership-change.test.mts. A held job is not processed, so its effect is run here.
const PROMPT_JOB = 'entity-listeners.processCommunityAgentPromptsDeactivated'

type PromptJobData = { actorUserId: string; userId: string; communityId: string }

const isFor = (userId: string) => (data: unknown) => (data as PromptJobData).userId === userId

async function createCommunityWithOwner() {
  const [owner, target] = await Promise.all([createTestUser(), createTestUser()])
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const pair = { communityId: community.id, userId: target.id }
  return { owner, target, community, pair }
}

async function insertSlotAndActivePrompt({
  communityId,
  userId,
}: {
  communityId: string
  userId: string
}) {
  await insertTestCommunityClassifierSlot(communityId, userId)
  return insertTestCommunityAgentPrompt({ communityId, createdById: userId, slotAllocated: true })
}

async function recordEvent({ communityId, userId }: { communityId: string; userId: string }) {
  await using query = await beginTransaction()
  const id = await recordCommunityBanReconciliation(communityId, userId, { query })
  await query.commit()
  return id
}

/** A banned moderator with a slot, an active prompt and a pending cleanup event. */
async function createBannedModerator() {
  const fixture = await createCommunityWithOwner()
  await insertTestCommunityMember({ ...fixture.pair, role: 'moderator' })
  const prompt = await insertSlotAndActivePrompt(fixture.pair)
  await insertTestCommunityBan({ ...fixture.pair, bannedById: fixture.owner.id })
  return { ...fixture, prompt, eventId: await recordEvent(fixture.pair) }
}

const readRole = async (communityId: string, userId: string) =>
  (await getCommunityMember(communityId, userId, { readOnly: false }))?.role ?? null

const listEvents = ({ communityId, userId }: { communityId: string; userId: string }) =>
  listTestCommunityBanReconciliationIds(communityId, userId)

const isAllocated = async (promptId: string) =>
  (await getCommunityAgentPrompt(promptId))!.is_slot_allocated

/** Runs the cleanup up to its held prompt job admission. */
async function runUntilPromptAdmission(eventId: string, userId: string) {
  const gate = holdQueueAdmission(background, PROMPT_JOB, isFor(userId))
  const run = processCommunityBanReconciliation(eventId)
  // A run that finishes without asking for the job fails here instead of timing out.
  const reached = await Promise.race([
    gate.entered.then(() => 'admitting prompt cleanup'),
    run.then(() => 'finished without prompt cleanup'),
  ])
  expect(reached).toBe('admitting prompt cleanup')
  return { gate, run }
}

/** Runs the cleanup with the prompt job admission failing. */
async function failPromptAdmission(eventId: string, userId: string) {
  const add = background.add
  const failing = vi.spyOn(background, 'add').mockImplementation((name, data, options) => {
    if (name === PROMPT_JOB && isFor(userId)(data))
      return Promise.reject(new Error('queue unavailable'))
    return add.call(background, name, data, options)
  })
  onTestFinished(() => failing.mockRestore())
  await expect(processCommunityBanReconciliation(eventId)).rejects.toThrow('queue unavailable')
  failing.mockRestore()
}

/** Admits the held job, applies its effect, and returns its data. */
async function admitPromptCleanup({
  gate,
  run,
}: Awaited<ReturnType<typeof runUntilPromptAdmission>>) {
  gate.release()
  expect(await run).toBe(true)
  const job = (await gate.admitted)!
  gate.restore()
  const data = job.data as PromptJobData
  await job.remove()
  await deactivateCommunityPromptsForUser(data.actorUserId, data.userId, data.communityId)
  return data
}

describe('prompt cleanup after ban reconciliation', () => {
  it.each([
    ['a non-member who joined', false],
    ['a member who left, rejoined', true],
  ])('removes %s and was promoted beside the ban', async (_, startsAsMember) => {
    const { owner, target, community, pair } = await createCommunityWithOwner()
    if (startsAsMember) await insertTestCommunityMember({ ...pair, role: 'member' })
    const loaded = await loadCommunityWithViewer(community.id, target.id)
    let statement = ''
    let promptId = ''
    const restore = interceptPostgresTransactionQueriesForTest(
      (text, values) => {
        statement = text
        return (
          (text.includes('/* banUserFromCommunity:kick */') ||
            text.includes('/* recordModeratorAction')) &&
          // The moderator action passes its row as one JSON parameter.
          JSON.stringify(values).includes(target.id)
        )
      },
      async () => {
        // Leaving before the kick makes it miss. The ban is still open, so no write sees it.
        if (statement.includes('/* banUserFromCommunity:kick */')) {
          await leaveCommunity(target.id, loaded)
          return
        }
        restore()
        await joinCommunity(target.id, community)
        await updateMemberRole(owner.id, community, target.id, 'moderator')
        promptId = (await insertSlotAndActivePrompt(pair)).id
      },
    )
    onTestFinished(restore)
    await banUserFromCommunity(owner, community.id, target.id)
    expect(await readRole(community.id, target.id)).toBe('moderator')
    const events = await listEvents(pair)
    // The ban's event and the join's event.
    expect(events).toHaveLength(2)

    await admitPromptCleanup(await runUntilPromptAdmission(events[0]!, target.id))
    expect(await processCommunityBanReconciliation(events[1]!)).toBe(true)

    expect(await readRole(community.id, target.id)).toBeNull()
    expect(await getTestCommunityClassifierSlotHolder(community.id)).toBeNull()
    expect(await isAllocated(promptId)).toBe(false)
    expect(await listEvents(pair)).toEqual([])
  })

  it('keeps the event until the prompt cleanup is admitted, then does nothing again', async () => {
    const { owner, target, community, pair, prompt, eventId } = await createBannedModerator()
    const held = await runUntilPromptAdmission(eventId, target.id)
    // Committed before admission: membership and slot are gone and the event is still pending.
    expect(await readRole(community.id, target.id)).toBeNull()
    expect(await getTestCommunityClassifierSlotHolder(community.id)).toBeNull()
    expect(await listEvents(pair)).toEqual([eventId])
    expect(await admitPromptCleanup(held)).toEqual({ actorUserId: owner.id, ...pair })

    expect(await isAllocated(prompt.id)).toBe(false)
    expect(await listEvents(pair)).toEqual([])
    expect(await processCommunityBanReconciliation(eventId)).toBe(false)
  })

  it('admits the cleanup on a later run after a failed admission', async () => {
    const { target, community, pair, prompt, eventId } = await createBannedModerator()
    await failPromptAdmission(eventId, target.id)
    expect(await readRole(community.id, target.id)).toBeNull()
    expect(await listEvents(pair)).toEqual([eventId])
    expect(await isAllocated(prompt.id)).toBe(true)

    // Nothing is left to remove, so the allocated prompt is what shows the cleanup is still owed.
    await admitPromptCleanup(await runUntilPromptAdmission(eventId, target.id))

    expect(await isAllocated(prompt.id)).toBe(false)
    expect(await listEvents(pair)).toEqual([])
  })

  it.each(['lifted', 'expired'] as const)(
    'still cleans up after a failed admission when the ban is then %s',
    async ended => {
      const { owner, target, community, pair, prompt, eventId } = await createBannedModerator()
      await failPromptAdmission(eventId, target.id)
      if (ended === 'lifted') await liftAllCommunityBans(owner, community.id, target.id)
      else await expireTestCommunityBans(community.id, target.id)

      await admitPromptCleanup(await runUntilPromptAdmission(eventId, target.id))

      expect(await isAllocated(prompt.id)).toBe(false)
      expect(await listEvents(pair)).toEqual([])
    },
  )

  it('keeps the prompts of a lifted-ban user who is a moderator again', async () => {
    const { owner, target, community, pair, prompt, eventId } = await createBannedModerator()
    await failPromptAdmission(eventId, target.id)
    await liftAllCommunityBans(owner, community.id, target.id)
    await joinCommunity(target.id, community)
    await updateMemberRole(owner.id, community, target.id, 'moderator')

    for (const id of await listEvents(pair)) await processCommunityBanReconciliation(id)

    expect(await readRole(community.id, target.id)).toBe('moderator')
    expect(await isAllocated(prompt.id)).toBe(true)
    expect(await listEvents(pair)).toEqual([])
  })

  it.each(['joins', 'is banned'] as const)(
    'keeps the prompts of an administrator with no moderator role who %s',
    async change => {
      const { owner, community } = await createCommunityWithOwner()
      const admin = await createTestUser({ administrator: true })
      const pair = { communityId: community.id, userId: admin.id }
      const prompt = await insertSlotAndActivePrompt(pair)

      if (change === 'joins') await joinCommunity(admin.id, community)
      else await banUserFromCommunity(owner, community.id, admin.id)
      for (const id of await listEvents(pair)) await processCommunityBanReconciliation(id)

      expect(await isAllocated(prompt.id)).toBe(true)
      expect(await listEvents(pair)).toEqual([])
    },
  )

  it('never removes an owner or their slot and prompts', async () => {
    const { owner, community, pair } = await createCommunityWithOwner()
    await insertTestCommunityMember({ ...pair, role: 'owner' })
    const prompt = await insertSlotAndActivePrompt(pair)
    await insertTestCommunityBan({ ...pair, bannedById: owner.id })

    expect(await processCommunityBanReconciliation(await recordEvent(pair))).toBe(true)

    expect(await readRole(community.id, pair.userId)).toBe('owner')
    expect(await getTestCommunityClassifierSlotHolder(community.id)).toBe(pair.userId)
    expect(await isAllocated(prompt.id)).toBe(true)
    expect(await listEvents(pair)).toEqual([])
  })

  it.each([
    ['lifted', { liftedAt: new Date() }],
    ['expired', { expiresAt: new Date(Date.now() - 60_000) }],
  ])('removes nobody when the ban is %s', async (_, ended) => {
    const { owner, community, pair } = await createCommunityWithOwner()
    await insertTestCommunityMember({ ...pair, role: 'moderator' })
    const prompt = await insertSlotAndActivePrompt(pair)
    await insertTestCommunityBan({ ...pair, bannedById: owner.id, ...ended })

    expect(await processCommunityBanReconciliation(await recordEvent(pair))).toBe(true)

    expect(await readRole(community.id, pair.userId)).toBe('moderator')
    expect(await getTestCommunityClassifierSlotHolder(community.id)).toBe(pair.userId)
    expect(await isAllocated(prompt.id)).toBe(true)
    expect(await listEvents(pair)).toEqual([])
  })

  it('removes a regular member and consumes the event without a prompt job', async () => {
    const { owner, community, pair } = await createCommunityWithOwner()
    await insertTestCommunityMember({ ...pair, role: 'member' })
    await insertTestCommunityBan({ ...pair, bannedById: owner.id })
    const eventId = await recordEvent(pair)
    const add = vi.spyOn(background, 'add')
    onTestFinished(() => add.mockRestore())

    expect(await processCommunityBanReconciliation(eventId)).toBe(true)

    expect(
      add.mock.calls.filter(([name, data]) => name === PROMPT_JOB && isFor(pair.userId)(data)),
    ).toEqual([])
    expect(await readRole(community.id, pair.userId)).toBeNull()
    expect(await listEvents(pair)).toEqual([])
  })
})
