import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import { setupHousehold } from '@voucha/test-helpers/experience-subject-fixtures'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestHousehold,
  insertTestHouseholdMembership,
} from '@voucha/test-helpers'
import { suspendTestUser } from '@voucha/test-helpers/entities/users-lifecycle'
import { setHouseholdFinancialAccess } from '@services/individuals-households/financial-access'
import { upsertUserFinancialProfile } from '@services/user-financial-profiles'
import { addApprovedExperienceToProfile } from '@services/experiences/profile-record'

/** A member with a stored profile, and a report the owner wrote about them. */
async function setupReportAboutMember() {
  const fixture = await setupHousehold()
  const { member, ownerRequest, memberRequest, experience, householdId } = fixture
  const subject = { subject_individual_id: member.individual_id }
  await memberRequest
    .put('/api/v1/my/financial-profile')
    .send({ credit_score_range: '670-739' })
    .expect(200)
  const created = await ownerRequest
    .post('/api/v1/posts')
    .send({ ...experience, ...subject, post_type: 'experience' })
    .expect(201)
  const postId = created.body.post.id as string
  const read = (status: number) =>
    ownerRequest.get('/api/v1/my/financial-profile').query(subject).expect(status)
  const save = (status: number) =>
    ownerRequest
      .put('/api/v1/my/financial-profile')
      .query({ experience_post_id: postId })
      .send({ credit_score_range: '740-799' })
      .expect(status)
  const record = (status: number) =>
    ownerRequest.put(`/api/v1/my/experience-profile-records/${postId}`).expect(status)
  const accessPath = `/api/v1/households/${householdId}/financial-access`
  return { ...fixture, postId, subject, read, save, record, accessPath }
}

async function refusedScore(fixture: Awaited<ReturnType<typeof setupReportAboutMember>>) {
  await fixture.read(404)
  await fixture.save(404)
  await fixture.record(404)
  const stored = await fixture.memberRequest.get('/api/v1/my/financial-profile').expect(200)
  return stored.body.financial_profile.credit_score_range as string
}

type MembershipRow = { individual: { user_id: string }; financial_access_granted: boolean | null }

function accessByUser(rows: MembershipRow[]) {
  return Object.fromEntries(rows.map(row => [row.individual.user_id, row.financial_access_granted]))
}

describe('household member financial access', () => {
  it('refuses the owner by default, for read and for write', async () => {
    expect(await refusedScore(await setupReportAboutMember())).toBe('670-739')
  })

  it('answers a refused read the same whether or not a profile exists', async () => {
    const { member, ownerRequest } = await setupHousehold()
    const subject = { subject_individual_id: member.individual_id }
    const withoutProfile = await ownerRequest
      .get('/api/v1/my/financial-profile')
      .query(subject)
      .expect(404)
    const fixture = await setupReportAboutMember()
    const withProfile = await fixture.read(404)
    expect(withProfile.body.message).toBe(withoutProfile.body.message)
  })

  it('allows the owner after the member grants, and refuses again after withdrawal', async () => {
    const fixture = await setupReportAboutMember()
    await fixture.grantFinancialAccess()
    await fixture.grantFinancialAccess()
    expect((await fixture.read(200)).body.financial_profile.credit_score_range).toBe('670-739')
    await fixture.save(200)
    await fixture.record(200)

    await fixture.memberRequest.delete(fixture.accessPath).expect(204)
    await fixture.read(404)
    await fixture.save(404)
    await fixture.record(404)
  })

  it('accepts a grant in only the newer of two shared households for every use', async () => {
    const fixture = await setupReportAboutMember()
    const { member, ownerRequest, memberRequest } = fixture
    const { id: newerHouseholdId } = await insertTestHousehold(fixture.owner.id)
    await insertTestHouseholdMembership({
      householdId: newerHouseholdId,
      individualId: member.individual_id!,
    })
    const newerAccessPath = `/api/v1/households/${newerHouseholdId}/financial-access`
    await memberRequest.put(newerAccessPath).expect(204)

    const subjects = await ownerRequest.get('/api/v1/my/experience-subjects').expect(200)
    expect(subjects.body.results).toEqual([
      expect.objectContaining({
        individual_id: member.individual_id,
        awaiting_financial_access: false,
      }),
    ])
    await fixture.read(200)
    await fixture.save(200)
    await fixture.record(200)
  })

  it('shows and withdraws consent in every household shared with that owner', async () => {
    const fixture = await setupReportAboutMember()
    const { member, ownerRequest, memberRequest, householdId } = fixture
    const { id: newerHouseholdId } = await insertTestHousehold(fixture.owner.id)
    await insertTestHouseholdMembership({
      householdId: newerHouseholdId,
      individualId: member.individual_id!,
    })
    const otherOwner = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const { id: otherHouseholdId } = await insertTestHousehold(otherOwner.id)
    await insertTestHouseholdMembership({
      householdId: otherHouseholdId,
      individualId: member.individual_id!,
    })
    const shown = async (request: typeof memberRequest, id: string) => {
      const { body } = await request.get(`/api/v1/households/${id}/memberships`).expect(200)
      return accessByUser(body.results)[member.id]
    }
    const setAccess = (method: 'put' | 'delete', id: string) =>
      memberRequest[method](`/api/v1/households/${id}/financial-access`).expect(204)

    await setAccess('put', newerHouseholdId)
    await setAccess('put', otherHouseholdId)
    for (const id of [householdId, newerHouseholdId]) {
      expect([await shown(memberRequest, id), await shown(ownerRequest, id)]).toEqual([true, true])
    }

    await setAccess('put', householdId)
    await setAccess('delete', newerHouseholdId)
    for (const id of [householdId, newerHouseholdId]) {
      expect([await shown(memberRequest, id), await shown(ownerRequest, id)]).toEqual([
        false,
        false,
      ])
    }
    await fixture.read(404)
    await fixture.save(404)
    await fixture.record(404)
    // Another owner's consent is separate.
    expect(await shown(memberRequest, otherHouseholdId)).toBe(true)
  })

  it('lets nobody but the member grant', async () => {
    const fixture = await setupReportAboutMember()
    const outsider = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    // The owner holds their own membership, and naming the member is not possible.
    await fixture.ownerRequest.put(fixture.accessPath).expect(404)
    const outsiderRequest = createRequest()
    await outsiderRequest.authenticateAs(outsider)
    await outsiderRequest.put(fixture.accessPath).expect(404)
    expect(await refusedScore(fixture)).toBe('670-739')
  })

  it('starts a re-added member without access', async () => {
    const fixture = await setupReportAboutMember()
    const { ownerRequest, householdId, membership, member } = fixture
    await fixture.grantFinancialAccess()
    await ownerRequest
      .delete(`/api/v1/households/${householdId}/memberships/${membership.id}`)
      .expect(204)
    await insertTestHouseholdMembership({ householdId, individualId: member.individual_id! })
    await fixture.read(404)
  })

  it('lets a suspended member withdraw but not grant', async () => {
    const fixture = await setupReportAboutMember()
    await fixture.grantFinancialAccess()
    await suspendTestUser(fixture.member.id)
    await fixture.memberRequest.delete(fixture.accessPath).expect(204)
    await fixture.memberRequest.put(fixture.accessPath).expect(403)
    await fixture.read(404)
  })

  it('shows the state to the owner and the member only', async () => {
    const fixture = await setupReportAboutMember()
    const { member, ownerRequest, memberRequest, householdId } = fixture
    const bystander = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    await insertTestHouseholdMembership({ householdId, individualId: bystander.individual_id! })
    const stateOfMember = async () => {
      const response = await ownerRequest
        .get(`/api/v1/households/${householdId}/memberships`)
        .expect(200)
      return accessByUser(response.body.results)
    }
    expect(await stateOfMember()).toEqual({
      [fixture.owner.id]: null,
      [member.id]: false,
      [bystander.id]: false,
    })
    expect((await ownerRequest.get('/api/v1/my/experience-subjects')).body.results).toContainEqual(
      expect.objectContaining({
        individual_id: member.individual_id,
        awaiting_financial_access: true,
      }),
    )
    await fixture.grantFinancialAccess()
    expect(await stateOfMember()).toMatchObject({ [member.id]: true, [bystander.id]: false })

    const preview = await memberRequest
      .get('/api/v1/households')
      .query({ access: 'member' })
      .expect(200)
    expect(accessByUser(preview.body.membership_pages[householdId].results)).toEqual({
      [fixture.owner.id]: null,
      [member.id]: true,
      [bystander.id]: null,
    })
  })

  it.each([
    [
      'profile save',
      'upsertUserFinancialProfile:getExperienceSubject',
      (ownerId: string, postId: string) =>
        upsertUserFinancialProfile(ownerId, { credit_score_range: '740-799' }, postId),
    ],
    ['profile record', 'addApprovedExperienceToProfile:target', addApprovedExperienceToProfile],
  ] as const)(
    'does not report a withdrawal done while an owner %s it allowed is uncommitted',
    async (_name, marker, write) => {
      const fixture = await setupReportAboutMember()
      await fixture.grantFinancialAccess()
      let withdrawal: Promise<void> | undefined
      const restore = afterPostgresTransactionQueryForTest(
        marker,
        values => values.includes(fixture.owner.id),
        async transaction => {
          withdrawal = setHouseholdFinancialAccess(fixture.member, fixture.householdId, false)
          await waitForBlockedTestWriters(transaction, 'setHouseholdFinancialAccess', 1)
        },
      )
      try {
        await write(fixture.owner.id, fixture.postId)
        await withdrawal
      } finally {
        restore()
      }
      await expect(write(fixture.owner.id, fixture.postId)).rejects.toMatchObject({ status: 404 })
    },
  )
})
