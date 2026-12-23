import { createRequest } from './api/server.mts'
import { CONTRIBUTING_USER_AGE_MS } from './entities/contribution-gating.mts'
import { createTestUserWithAge } from './entities/users-direct.mts'
import { insertTestCard } from './entities/cards.mts'
import { insertTestHouseholdMembership } from './entities/households.mts'

export async function setupHousehold() {
  const [owner, member] = await Promise.all([
    createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
  ])
  const ownerRequest = createRequest()
  const memberRequest = createRequest()
  const [topicId] = await Promise.all([
    insertTestCard({ createdById: owner.id }),
    ownerRequest.authenticateAs(owner),
    memberRequest.authenticateAs(member),
  ])
  const created = await ownerRequest.post('/api/v1/households').send({}).expect(201)
  const householdId = created.body.household.id as string
  const membership = await insertTestHouseholdMembership({
    householdId,
    individualId: member.individual_id!,
  })
  const experience = {
    title: 'Card application',
    markdown: 'The application was approved.',
    experience_template_key: 'credit_card',
    structured_data: {
      topic_ids: [topicId],
      attempt: 'apply',
      result: 'approved',
      application_date: '2026-11-12',
      currency: 'usd',
      credit_score_range: '740-799',
    },
  }
  const grantFinancialAccess = () =>
    memberRequest.put(`/api/v1/households/${householdId}/financial-access`).expect(204)
  return {
    owner,
    member,
    ownerRequest,
    memberRequest,
    householdId,
    membership,
    experience,
    grantFinancialAccess,
  }
}
