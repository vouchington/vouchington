import { describe, expect, it } from 'vitest'
import { insertTestRewardsProgramStatus } from '@voucha/test-helpers/entities/rewards-program-statuses'
import { setTopicExperienceFacet } from '@services/topics/experience-facet'
import { setupHousehold } from '@voucha/test-helpers/experience-subject-fixtures'

describe('approved experience profile records', () => {
  it.each([
    ['card', '2026-11-12', 'day', '2025-01-12', '2025-01-15', true],
    ['rewards_program_status', '2026-11-12', 'day', '2025-01-12', '2025-01-15', true],
    ['card', '2025-01-10', 'day', '2025-01-05', '2025-01-15', false],
    ['rewards_program_status', '2025-01-01', 'month', '2025-01-12', '2025-01-15', false],
    ['card', '2025-01-10', 'day', '2025-01-12', '2025-01-15', true],
    ['rewards_program_status', '2024-12-01', 'month', '2025-01-12', '2025-01-15', true],
    ['card', '2025-01-10', 'day', '2025-01-12', null, false],
    ['rewards_program_status', '2025-01-10', 'day', '2025-01-12', null, false],
  ] as const)(
    'saves a %s application reported at %s (%s)',
    async (kind, applicationDate, precision, startedOn, endedOn, addsRecord) => {
      const fixture = await setupHousehold()
      const { owner, member, ownerRequest, memberRequest, experience } = fixture
      await fixture.grantFinancialAccess()
      const [cardId] = experience.structured_data.topic_ids
      const topicId =
        kind === 'card' ? cardId : await insertTestRewardsProgramStatus({ createdById: owner.id })
      await setTopicExperienceFacet(topicId, 'credit_card', {})
      const payload = {
        ...experience,
        post_type: 'experience',
        subject_individual_id: member.individual_id,
        structured_data: {
          ...experience.structured_data,
          topic_ids: [topicId],
          application_date: applicationDate,
          occurred_precision: precision,
        },
      }
      const created = await ownerRequest.post('/api/v1/posts').send(payload).expect(201)
      const listPath = kind === 'card' ? '/api/v1/my/cards' : '/api/v1/my/rewards-program-statuses'
      const savePath = `/api/v1/my/experience-profile-records/${created.body.post.id}`
      const topicKey = `${kind}_topic_id`
      const startKey = kind === 'card' ? 'opened_on' : 'started_on'
      const inactiveKey = kind === 'card' ? 'closed_on' : 'expires_on'
      expect((await memberRequest.get(listPath).expect(200)).body.results).toEqual([])
      const old = await memberRequest
        .post(listPath)
        .send({ [topicKey]: topicId })
        .expect(201)
      await memberRequest
        .patch(`${listPath}/${old.body[kind].id}`)
        .send({ [startKey]: startedOn, [inactiveKey]: endedOn })
        .expect(200)
      await memberRequest.put(savePath).expect(404)
      await ownerRequest.put(savePath).expect(200)
      await ownerRequest.put(savePath).expect(200)
      const pastRecord = expect.objectContaining({
        [topicKey]: topicId,
        [inactiveKey]: endedOn,
      })
      const newRecord = expect.objectContaining({ [topicKey]: topicId, [inactiveKey]: null })
      expect((await memberRequest.get(listPath).expect(200)).body.results).toEqual(
        addsRecord ? [pastRecord, newRecord] : [pastRecord],
      )
      expect((await ownerRequest.get(listPath).expect(200)).body.results).toEqual([])
    },
  )
})
