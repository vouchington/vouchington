import { it, expect, describe, beforeAll } from 'vitest'
import {
  getCommunityAgentPromptChangeRowsForTest,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  type TestCommunityAgentPrompt,
} from '@voucha/test-helpers'
import { archiveCommunities } from '@services/communities/archive'
import { updateCommunityAgentPrompt } from './update.mts'
import type { PrivateUser } from '@services/users/types'
import type { Community } from '@services/communities/types'

describe('update', () => {
  let user: PrivateUser
  let other: PrivateUser
  let community: Community
  let prompt: TestCommunityAgentPrompt

  beforeAll(async () => {
    ;[user, other] = await Promise.all([createTestUser(), createTestUser()])
    community = await insertTestCommunity({ createdById: user.id })
    await insertTestCommunityMember({ communityId: community.id, userId: user.id, role: 'owner' })
    prompt = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: user.id,
      prompt: 'Original prompt text',
    })
  })

  describe('updateCommunityAgentPrompt', () => {
    it('lets another moderator change only the action and records the actor', async () => {
      const moderator = await createTestUser()
      await insertTestCommunityMember({
        communityId: community.id,
        userId: moderator.id,
        role: 'moderator',
      })
      const rule = await insertTestCommunityAgentPrompt({
        communityId: community.id,
        createdById: user.id,
      })
      await expect(
        updateCommunityAgentPrompt(moderator, rule, {
          prompt: 'changed',
          automod_action: 'unpublish',
        }),
      ).rejects.toMatchObject({ status: 403 })
      const updated = await updateCommunityAgentPrompt(moderator, rule, {
        automod_action: 'review_queue',
      })
      expect(updated).toMatchObject({ prompt: rule.prompt, automod_action: 'review_queue' })
      expect(await getCommunityAgentPromptChangeRowsForTest(rule.id)).toMatchObject([
        {
          revised_by_id: moderator.id,
          changes: { automod_action: { before: 'record_only', after: 'review_queue' } },
        },
      ])
    })

    it('uses current text and action for edits made from an earlier read', async () => {
      const stale = await insertTestCommunityAgentPrompt({
        communityId: community.id,
        createdById: user.id,
        prompt: 'Original',
      })
      await updateCommunityAgentPrompt(user, stale, { prompt: 'Current' })
      const changed = await updateCommunityAgentPrompt(user, stale, { automod_action: 'unpublish' })
      expect(changed).toMatchObject({ prompt: 'Current', automod_action: 'unpublish' })
      const edited = await updateCommunityAgentPrompt(user, stale, { prompt: 'Final' })
      expect(edited).toMatchObject({ prompt: 'Final', automod_action: 'unpublish' })
      const history = await getCommunityAgentPromptChangeRowsForTest(stale.id)
      expect(history.map(row => row.changes)).toEqual(
        expect.arrayContaining([
          { automod_action: { before: 'record_only', after: 'unpublish' } },
          { prompt: { before: 'Current', after: 'Final' } },
        ]),
      )
    })

    it('updates prompt text', async () => {
      const p = await insertTestCommunityAgentPrompt({
        communityId: community.id,
        createdById: user.id,
        prompt: 'Before',
      })
      const updated = await updateCommunityAgentPrompt(user, p, { prompt: 'After' })
      expect(updated.prompt).toBe('After')
      expect(updated.id).toBe(p.id)
    })

    it('trims whitespace from updated prompt', async () => {
      const p = await insertTestCommunityAgentPrompt({
        communityId: community.id,
        createdById: user.id,
      })
      const updated = await updateCommunityAgentPrompt(user, p, { prompt: '  trimmed  ' })
      expect(updated.prompt).toBe('trimmed')
    })

    it('no-op update (no fields) preserves existing prompt', async () => {
      const p = await insertTestCommunityAgentPrompt({
        communityId: community.id,
        createdById: user.id,
        prompt: 'Unchanged',
      })
      const updated = await updateCommunityAgentPrompt(user, p, {})
      expect(updated.prompt).toBe('Unchanged')
    })

    it('rejects update by non-creator', async () => {
      await expect(
        updateCommunityAgentPrompt(other, prompt, { prompt: 'Hacked' }),
      ).rejects.toMatchObject({ status: 403 })
    })

    it('rejects empty prompt string', async () => {
      await expect(
        updateCommunityAgentPrompt(user, prompt, { prompt: '   ' }),
      ).rejects.toMatchObject({ status: 422 })
    })

    it('rejects prompt over 10000 characters', async () => {
      await expect(
        updateCommunityAgentPrompt(user, prompt, { prompt: 'x'.repeat(10001) }),
      ).rejects.toMatchObject({ status: 422 })
    })

    it('rejects updates in archived communities', async () => {
      const archivedCommunity = await insertTestCommunity({
        createdById: user.id,
        slug: `prompt-update-archived-${Date.now()}`,
      })
      const archivedPrompt = await insertTestCommunityAgentPrompt({
        communityId: archivedCommunity.id,
        createdById: user.id,
        prompt: 'Archived prompt',
      })
      await archiveCommunities([archivedCommunity.id], user.id)

      await expect(
        updateCommunityAgentPrompt(user, archivedPrompt, { prompt: 'nope' }),
      ).rejects.toMatchObject({ status: 403, message: 'Community is archived' })
    })
  })
})
