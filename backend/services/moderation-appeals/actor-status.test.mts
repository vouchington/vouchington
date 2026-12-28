import { describe, it, expect, beforeAll } from 'vitest'
import {
  createTestUser,
  insertTestPost,
  insertTestUserWarning,
  softDeleteUser,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@voucha/types/entities/user'
import { createModerationAppeal } from './create.mts'
import { parseCreateModerationAppealInput } from './parse.mts'
import { getModerationAppealById, listModerationAppeals } from './get.mts'

async function createWarningAppeal(appellant: PrivateUser, actor: PrivateUser) {
  const warning = await insertTestUserWarning({
    userId: appellant.id,
    issuedById: actor.id,
    reason: 'actor status test',
  })
  const input = parseCreateModerationAppealInput({
    target_type: 'warning',
    target_id: warning.id,
    appeal_reason: 'Checking actor status.',
  })
  const { appeal } = await createModerationAppeal(appellant, WEB_PROVENANCE, input)
  return appeal
}

describe('moderation appeal actor deletion status', () => {
  let moderator: PrivateUser

  beforeAll(async () => {
    moderator = await createTestUser({ extraRoles: ['moderator'] })
  })

  it('marks named active appellant and decision actor as not deleted', async () => {
    const appellant = await createTestUser()
    const actor = await createTestUser()
    const created = await createWarningAppeal(appellant, actor)

    const detail = await getModerationAppealById(created.id, moderator)
    expect(detail?.staff_context?.appellant).toMatchObject({
      id: appellant.id,
      username: appellant.username,
      is_deleted: false,
    })
    expect(detail?.staff_context?.original_decision.actor).toMatchObject({
      id: actor.id,
      username: actor.username,
      is_deleted: false,
    })

    const { appeals } = await listModerationAppeals({
      appellantUserId: appellant.id,
      status: 'pending',
      viewer: moderator,
    })
    const row = appeals.find(item => item.id === created.id)
    expect(row?.appellant).toMatchObject({
      id: appellant.id,
      username: appellant.username,
      is_deleted: false,
    })
  })

  it('marks active appellant and decision actor without a username as not deleted', async () => {
    const appellant = await createTestUser({ noUsername: true })
    const actor = await createTestUser({ noUsername: true })
    const created = await createWarningAppeal(appellant, actor)

    const detail = await getModerationAppealById(created.id, moderator)
    expect(detail?.staff_context?.appellant).toEqual({
      id: appellant.id,
      username: null,
      verified_display_name: null,
      profile_image_id: null,
      is_deleted: false,
    })
    expect(detail?.staff_context?.original_decision.actor).toEqual({
      id: actor.id,
      username: null,
      verified_display_name: null,
      profile_image_id: null,
      is_deleted: false,
    })

    const { appeals } = await listModerationAppeals({
      appellantUserId: appellant.id,
      status: 'pending',
      viewer: moderator,
    })
    const row = appeals.find(item => item.id === created.id)
    expect(row?.appellant).toEqual({
      id: appellant.id,
      username: null,
      verified_display_name: null,
      profile_image_id: null,
      is_deleted: false,
    })
  })

  it('marks soft-deleted appellant and decision actor as deleted while preserving ids', async () => {
    const appellant = await createTestUser()
    const actor = await createTestUser()
    const created = await createWarningAppeal(appellant, actor)

    await softDeleteUser(appellant.id)
    await softDeleteUser(actor.id)

    const detail = await getModerationAppealById(created.id, moderator)
    expect(detail?.staff_context?.appellant).toEqual({
      id: appellant.id,
      username: null,
      verified_display_name: null,
      profile_image_id: null,
      is_deleted: true,
    })
    expect(detail?.staff_context?.original_decision.actor).toEqual({
      id: actor.id,
      username: null,
      verified_display_name: null,
      profile_image_id: null,
      is_deleted: true,
    })

    const { appeals } = await listModerationAppeals({
      appellantUserId: appellant.id,
      status: 'pending',
      viewer: moderator,
    })
    const row = appeals.find(item => item.id === created.id)
    expect(row?.appellant).toEqual({
      id: appellant.id,
      username: null,
      verified_display_name: null,
      profile_image_id: null,
      is_deleted: true,
    })
  })

  it.each([
    ['unnamed active', false],
    ['soft-deleted', true],
  ] as const)(
    'hides an anonymous appellant and its is_deleted flag from moderators (%s)',
    async (_label, shouldDelete) => {
      const author = await createTestUser({ noUsername: true })
      const postId = await insertTestPost({
        title: 'Anonymous removed post',
        slug: `anon-actor-status-${crypto.randomUUID()}`,
        createdById: author.id,
        markdown: 'Removed content',
        clearanceStatus: 'rejected',
        isAnonymous: true,
      })
      const input = parseCreateModerationAppealInput({
        target_type: 'removal',
        target_id: postId,
        appeal_reason: 'Please review',
      })
      const { appeal } = await createModerationAppeal(author, WEB_PROVENANCE, input)
      if (shouldDelete) await softDeleteUser(author.id)

      const detail = await getModerationAppealById(appeal.id, moderator)
      expect(detail?.appellant_user_id).toBeNull()
      expect(detail?.staff_context?.appellant).toBeNull()
      expect(JSON.stringify(detail?.staff_context?.appellant)).toBe('null')

      const { appeals } = await listModerationAppeals({
        appellantUserId: author.id,
        status: 'pending',
        viewer: moderator,
      })
      const row = appeals.find(item => item.id === appeal.id)
      expect(row?.appellant_user_id).toBeNull()
      expect(row?.appellant).toBeNull()
    },
  )
})
