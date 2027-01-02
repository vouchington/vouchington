import { describe, it, expect } from 'vitest'
import {
  archiveTestCommunity,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  removeTestCommunityMember,
} from '@voucha/test-helpers'
import { seedApplicationQuestions } from '@voucha/test-helpers/seed-application-questions'
import { interceptPostgresTransactionQueriesForTest } from '@voucha/test-helpers/injected-transaction-queries'
import { getApplicationForm, setApplicationQuestions } from './questions.mts'

describe('Application form revisions', () => {
  it.each(['removed', 'archived'])(
    'rejects a previously authorized draft after access changes (%s)',
    async state => {
      const owner = await createTestUser()
      const community = await insertTestCommunity({ createdById: owner.id })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner.id,
        role: 'owner',
      })
      const before = await getApplicationForm(community.id)
      if (state === 'removed') await removeTestCommunityMember(community.id, owner.id)
      else await archiveTestCommunity({ communityId: community.id, archivedById: owner.id })
      await expect(
        setApplicationQuestions(owner.id, community.id, before.revision, []),
      ).rejects.toMatchObject({ status: 403 })
      expect(await getApplicationForm(community.id)).toEqual(before)
    },
  )

  it('rolls a replacement back if advancing the revision fails', async () => {
    const formOwner = await createTestUser()
    const community = await insertTestCommunity({ createdById: formOwner.id })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: formOwner.id,
      role: 'owner',
    })
    await seedApplicationQuestions(formOwner.id, community.id, [
      { question: 'Keep', field_type: 'short_text' },
    ])
    const before = await getApplicationForm(community.id)
    const restore = interceptPostgresTransactionQueriesForTest(
      (statement, values) =>
        statement.startsWith('/* advanceApplicationForm */') && values[0] === community.id,
      async () => {
        throw new Error('injected revision failure')
      },
    )
    try {
      await expect(
        setApplicationQuestions(formOwner.id, community.id, before.revision, []),
      ).rejects.toThrow('injected revision failure')
    } finally {
      restore()
    }
    expect(await getApplicationForm(community.id)).toEqual(before)
  })
})
