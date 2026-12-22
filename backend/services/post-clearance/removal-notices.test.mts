import { withPostgresQueryFailureForTest } from '@voucha/test-helpers/postgres-query-failure'
import { describe, expect, it } from 'vitest'
import { createTestUser, getTestCurrentPostClearance, insertTestPost } from '@voucha/test-helpers'
import { rejectPostgresWriteForTest } from '@voucha/test-helpers/injected-failures'
import { getModerationSystemUserId } from '@services/users/system-users'
import { listNotifications } from '@services/notifications/list'
import { setPostClearanceStatus, updateClearanceStatus } from './update-status.mts'

async function setupRemoval() {
  const author = await createTestUser()
  const staff = await createTestUser({ administrator: true })
  const postId = await insertTestPost({
    title: 'Removal notice',
    slug: `removal-${crypto.randomUUID()}`,
    createdById: author.id,
    markdown: 'Moderated post',
    clearanceStatus: 'approved',
  })
  async function notices() {
    const page = await listNotifications(author.id, { readOnly: false })
    return Object.values(page.notifications).filter(
      row => row.post_id === postId && row.kind === 'post_removed',
    )
  }
  const confirm = () => updateClearanceStatus(postId, 'rejected', staff.id, 'staff_or_user')
  return { postId, notices, confirm }
}

describe('site removal notices', () => {
  it('does not repeat a system notice when staff confirm', async () => {
    const { postId, notices, confirm } = await setupRemoval()
    await updateClearanceStatus(
      postId,
      'rejected',
      await getModerationSystemUserId(),
      'staff_or_user',
    )
    expect(await notices()).toHaveLength(1)
    await confirm()
    expect(await notices()).toHaveLength(1)
  })

  it('notifies when staff confirm a silent system rejection', async () => {
    const { postId, notices, confirm } = await setupRemoval()
    await setPostClearanceStatus(postId, 'rejected', await getModerationSystemUserId())
    expect(await notices()).toHaveLength(0)
    await confirm()
    expect(await notices()).toHaveLength(1)
  })

  it('rolls back the removal if its notice cannot be written', async () => {
    const { postId, notices, confirm } = await setupRemoval()
    const failure = await withPostgresQueryFailureForTest(
      '/* createPostRemovedNotification */',
      () => confirm().catch((err: unknown) => err),
    )
    expect(failure.result).toBe(failure.error)
    expect((await getTestCurrentPostClearance(postId))?.clearance_status).toBe('approved')
    expect(await notices()).toHaveLength(0)
  })

  it('sends another notice after restoration and a new removal', async () => {
    const { postId, notices, confirm } = await setupRemoval()
    await confirm()
    await setPostClearanceStatus(postId, 'approved', await getModerationSystemUserId())
    await confirm()
    expect(await notices()).toHaveLength(2)
  })

  it('keeps the notice when the moderation log fails after commit and staff retry', async () => {
    const { postId, notices, confirm } = await setupRemoval()
    const error = new Error('log unavailable')
    const restore = rejectPostgresWriteForTest('/* recordModeratorAction */', error, values =>
      values.some(value => typeof value === 'string' && value.includes(postId)),
    )
    try {
      await expect(confirm()).rejects.toBe(error)
    } finally {
      restore()
    }
    expect(await notices()).toHaveLength(1)
    await confirm()
    expect(await notices()).toHaveLength(1)
  })
})
