import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUser,
  getTestCommunityClassifierSlotHolder,
  insertTestCommunity,
  insertTestCommunityClassifierSlot,
  insertTestCommunityMember,
  readEnqueuedJob,
} from '@voucha/test-helpers'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { emails } from '@queues/emails/queues'
import { initiateOwnershipTransfer } from '../../ownership-transfer.mts'
import { loadCommunityWithViewer } from '../../load-with-viewer.mts'
import { getCommunityMember } from '../get.mts'
import { leaveCommunity } from '../leave.mts'
import { removeMember } from '../remove.mts'
import { updateMemberRole } from '../update-role.mts'
import type { CommunityMemberRole } from '../../types.mts'

const STATEMENTS = {
  remove: '/* removeMember */',
  leave: '/* leaveCommunity */',
  demote: '/* updateMemberRole */',
} as const
type Action = keyof typeof STATEMENTS
const ACTIONS = Object.keys(STATEMENTS) as Action[]

async function fixture() {
  const [owner, moderator, member] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
  const add = (userId: string, role: CommunityMemberRole) =>
    insertTestCommunityMember({ communityId: community.id, userId, role })
  await add(owner.id, 'owner')
  await add(moderator.id, 'moderator')
  await add(member.id, 'member')
  const roleOf = async (userId: string) =>
    (await getCommunityMember(community.id, userId, { readOnly: false }))?.role ?? null
  return { owner, moderator, member, community, add, roleOf }
}
type Fixture = Awaited<ReturnType<typeof fixture>>

/** Each action on its usual subject: a moderator removes a member, a member leaves, an owner demotes. */
async function prepare(action: Action, f: Fixture) {
  if (action === 'remove') {
    const run = () => removeMember(f.moderator.id, f.community, f.member.id)
    return { run, subject: f.member.id, roleAfter: null }
  }
  if (action === 'leave') {
    const loaded = await loadCommunityWithViewer(f.community.id, f.member.id)
    const run = () => leaveCommunity(f.member.id, loaded)
    return { run, subject: f.member.id, roleAfter: null }
  }
  const run = () => updateMemberRole(f.owner.id, f.community, f.moderator.id, 'member')
  return { run, subject: f.moderator.id, roleAfter: 'member' }
}

/** Runs `change` once, on another connection, after the action's reads and before its write. */
function beforeWrite(action: Action, change: () => Promise<unknown>) {
  const restore = runBeforePostgresStatementForTest(STATEMENTS[action], async () => {
    restore()
    await change()
  })
  onTestFinished(restore)
}

describe.each(ACTIONS)('%s with an unrelated change in the middle', action => {
  it('succeeds while another member of the community is removed', async () => {
    const [f, bystander] = await Promise.all([fixture(), createTestUser()])
    await f.add(bystander.id, 'member')
    const { run, subject, roleAfter } = await prepare(action, f)
    beforeWrite(action, () => removeMember(f.owner.id, f.community, bystander.id))

    await run()

    expect(await f.roleOf(subject)).toBe(roleAfter)
    expect(await f.roleOf(bystander.id)).toBeNull()
  })

  it('succeeds while a moderator of another community is demoted', async () => {
    const [f, other] = await Promise.all([fixture(), fixture()])
    const { run, subject, roleAfter } = await prepare(action, f)
    beforeWrite(action, () =>
      updateMemberRole(other.owner.id, other.community, other.moderator.id, 'member'),
    )

    await run()

    expect(await f.roleOf(subject)).toBe(roleAfter)
    expect(await other.roleOf(other.moderator.id)).toBe('member')
  })
})

describe('removeMember with a role change in the middle', () => {
  it('refuses a moderator when the target has just been promoted', async () => {
    const f = await fixture()
    beforeWrite('remove', () => updateMemberRole(f.owner.id, f.community, f.member.id, 'moderator'))

    await expect(removeMember(f.moderator.id, f.community, f.member.id)).rejects.toMatchObject({
      status: 403,
      message: 'Moderators can only remove regular members',
    })
    expect(await f.roleOf(f.member.id)).toBe('moderator')
  })

  it.for(['demoted', 'removed'] as const)(
    'refuses a moderator who has just been %s',
    async change => {
      const f = await fixture()
      beforeWrite('remove', () =>
        change === 'removed'
          ? removeMember(f.owner.id, f.community, f.moderator.id)
          : updateMemberRole(f.owner.id, f.community, f.moderator.id, 'member'),
      )

      await expect(removeMember(f.moderator.id, f.community, f.member.id)).rejects.toMatchObject({
        status: 403,
        message: 'Forbidden',
      })
      expect(await f.roleOf(f.member.id)).toBe('member')
    },
  )

  it('releases the slot of a target an owner removes just after their promotion', async () => {
    const f = await fixture()
    beforeWrite('remove', async () => {
      await updateMemberRole(f.owner.id, f.community, f.member.id, 'moderator')
      await insertTestCommunityClassifierSlot(f.community.id, f.member.id)
    })

    await removeMember(f.owner.id, f.community, f.member.id)

    expect(await f.roleOf(f.member.id)).toBeNull()
    expect(await getTestCommunityClassifierSlotHolder(f.community.id)).toBeNull()
  })

  it('answers a conflict when the target has just become an owner', async () => {
    const f = await fixture()
    beforeWrite('remove', () => updateMemberRole(f.owner.id, f.community, f.member.id, 'owner'))

    await expect(removeMember(f.owner.id, f.community, f.member.id)).rejects.toMatchObject({
      status: 409,
      message: 'Conflicting community change, please retry.',
    })
    expect(await f.roleOf(f.member.id)).toBe('owner')
  })

  it('leaves one owner when two owners remove each other', async () => {
    const f = await fixture()
    await updateMemberRole(f.owner.id, f.community, f.moderator.id, 'owner')
    beforeWrite('remove', () => removeMember(f.moderator.id, f.community, f.owner.id))

    await expect(removeMember(f.owner.id, f.community, f.moderator.id)).rejects.toMatchObject({
      status: 409,
      message: 'Conflicting community change, please retry.',
    })
    expect(await f.roleOf(f.owner.id)).toBeNull()
    expect(await f.roleOf(f.moderator.id)).toBe('owner')
  })
})

describe('leaveCommunity with a role change in the middle', () => {
  it('refuses a member who has just become an owner', async () => {
    const f = await fixture()
    const { run } = await prepare('leave', f)
    beforeWrite('leave', () => updateMemberRole(f.owner.id, f.community, f.member.id, 'owner'))

    await expect(run()).rejects.toMatchObject({
      status: 422,
      message: 'Owners cannot leave a community. Transfer ownership first or delete the community.',
    })
    expect(await f.roleOf(f.member.id)).toBe('owner')
  })

  it('refuses a member who has just been removed', async () => {
    const f = await fixture()
    const { run } = await prepare('leave', f)
    beforeWrite('leave', () => removeMember(f.owner.id, f.community, f.member.id))

    await expect(run()).rejects.toMatchObject({
      status: 404,
      message: 'You are not a member of this community',
    })
  })

  it('releases the slot of a member who is promoted as they leave', async () => {
    const f = await fixture()
    const { run } = await prepare('leave', f)
    beforeWrite('leave', async () => {
      await updateMemberRole(f.owner.id, f.community, f.member.id, 'moderator')
      await insertTestCommunityClassifierSlot(f.community.id, f.member.id)
    })

    await run()

    expect(await f.roleOf(f.member.id)).toBeNull()
    expect(await getTestCommunityClassifierSlotHolder(f.community.id)).toBeNull()
  })
})

describe('demotion with a role change in the middle', () => {
  it('treats a member promoted just before the write as a demoted moderator', async () => {
    const f = await fixture()
    beforeWrite('demote', () => updateMemberRole(f.owner.id, f.community, f.member.id, 'moderator'))

    const { roleChangeEmailEnqueue } = await updateMemberRole(
      f.owner.id,
      f.community,
      f.member.id,
      'member',
    )

    expect(roleChangeEmailEnqueue).not.toBeNull()
    const job = await readEnqueuedJob(emails, await roleChangeEmailEnqueue)
    expect(job.data).toMatchObject({
      input: { userId: f.member.id },
      variables: { newRole: 'member', direction: 'demoted' },
    })
    expect(await f.roleOf(f.member.id)).toBe('member')
  })

  it('refuses when the target has just become an owner', async () => {
    const f = await fixture()
    beforeWrite('demote', () => updateMemberRole(f.owner.id, f.community, f.moderator.id, 'owner'))

    await expect(
      updateMemberRole(f.owner.id, f.community, f.moderator.id, 'member'),
    ).rejects.toMatchObject({ status: 422, message: 'Cannot change the role of another owner' })
    expect(await f.roleOf(f.moderator.id)).toBe('owner')
  })

  it('refuses an owner who has just handed ownership over', async () => {
    const [f, successor] = await Promise.all([fixture(), createTestUser()])
    await f.add(successor.id, 'moderator')
    beforeWrite('demote', () => initiateOwnershipTransfer(f.owner.id, f.community, successor.id))

    await expect(
      updateMemberRole(f.owner.id, f.community, f.moderator.id, 'member'),
    ).rejects.toMatchObject({ status: 403, message: 'Only owners can change member roles' })
    expect(await f.roleOf(f.moderator.id)).toBe('moderator')
  })

  it('refuses when the target has just left', async () => {
    const f = await fixture()
    const loaded = await loadCommunityWithViewer(f.community.id, f.moderator.id)
    beforeWrite('demote', () => leaveCommunity(f.moderator.id, loaded))

    await expect(
      updateMemberRole(f.owner.id, f.community, f.moderator.id, 'member'),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Target user is not a member of this community',
    })
  })
})
