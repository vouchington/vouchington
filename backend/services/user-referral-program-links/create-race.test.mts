import { describe, expect, it } from 'vitest'
import { CONFLICT, NOT_FOUND } from '@modules/on-error/error-codes'
import { createOfficialReferralLink } from '@services/official-referral-program-links/create'
import { upsertSystemUser } from '@services/users/system-users'
import {
  beginTransaction,
  createReferralProgramFixture,
  createTestUserDirect,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { disableReferralProgramByTopicId } from '@voucha/test-helpers/entities/referral-programs'
import { runCleanupBehindTestWrite } from '@voucha/test-helpers/postgres-client-lock-observer'
import { deleteReferralProgramTopicDuringInsertForTest } from '@voucha/test-helpers/postgres-fk-target-race'
import { createUserReferralLink } from './create.mts'
import { createChildReferralLinks } from './create-child.mts'

async function setup(path: string) {
  const user = await createTestUserDirect({ administrator: path === 'createOfficialReferralLink' })
  const { referralProgramId, hostname } = await createReferralProgramFixture({
    createdById: user.id,
  })
  const data = { referral_program_id: referralProgramId, url: `https://${hostname}/ref/new` }
  if (path === 'createOfficialReferralLink') {
    await upsertSystemUser('voucha', 'official')
    return {
      referralProgramId,
      insert: () => createOfficialReferralLink(user, WEB_PROVENANCE, data),
    }
  }
  if (path === 'createChildReferralLinks') {
    const parentProgram = await createReferralProgramFixture({ createdById: user.id })
    const parent = await createUserReferralLink(user, WEB_PROVENANCE, {
      user_id: user.id,
      referral_program_id: parentProgram.referralProgramId,
      url: `https://${parentProgram.hostname}/ref/parent`,
    })
    return {
      referralProgramId,
      insert: async () => {
        await using query = await beginTransaction()
        const rows = await createChildReferralLinks(
          user.id,
          WEB_PROVENANCE,
          [{ userId: user.id, referralProgramId, parentLinkId: parent.id, url: data.url }],
          { query },
        )
        await query.commit()
        return rows
      },
    }
  }
  return {
    referralProgramId,
    insert: () => createUserReferralLink(user, WEB_PROVENANCE, { ...data, user_id: user.id }),
  }
}

describe.each(['createUserReferralLink', 'createOfficialReferralLink', 'createChildReferralLinks'])(
  '%s',
  path => {
    const queryMarker = `/* ${path} */`
    it('reports a retryable conflict when the program is disabled during insertion', async () => {
      const { referralProgramId, insert } = await setup(path)
      await expect(
        runCleanupBehindTestWrite<unknown>(
          queryMarker,
          query => disableReferralProgramByTopicId(referralProgramId, { query }),
          insert,
        ),
      ).rejects.toMatchObject({
        status: 409,
        code: CONFLICT,
        message: 'Referral program status changed. Please retry.',
      })
    })

    it('reports a missing topic when the program is deleted during insertion', async () => {
      const { referralProgramId, insert } = await setup(path)
      const outcome = await deleteReferralProgramTopicDuringInsertForTest<unknown>(
        queryMarker,
        referralProgramId,
        insert,
      )
      expect(outcome).toMatchObject({
        error: { status: 404, code: NOT_FOUND, message: 'Topic not found' },
      })
    })
  },
)
