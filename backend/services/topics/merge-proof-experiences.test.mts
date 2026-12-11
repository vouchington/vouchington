import { describe, expect, it } from 'vitest'
import {
  createTestPost,
  createTestTopic,
  createTestUser,
  getPostExperienceTopicIds,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'
import { captureAddedPublicationEffectsForScopes } from '@voucha/test-helpers/publication-effect-jobs'

const contentBase64 = Buffer.from('%PDF-1.7\nProof evidence\n%%EOF').toString('base64')

describe('topic merge experience proof verification', () => {
  it.each([false, true])(
    'invalidates proof when an experience tag moves or collides: %s',
    async collision => {
      const [author, admin] = await Promise.all([
        createTestUser(),
        createTestUser({ administrator: true }),
      ])
      const [source, destination] = await Promise.all([
        createTestTopic({ user: admin, topic_type: 'card' }),
        createTestTopic({ user: admin, topic_type: 'card' }),
      ])
      const experience = await createTestPost({
        user: author,
        post_type: 'experience',
        experience_template_key: 'credit_card',
        structured_data: {
          topic_ids: collision ? [source.id, destination.id] : [source.id],
          result: 'approved',
        },
      })
      const authorRequest = createRequest()
      const adminRequest = createRequest()
      await Promise.all([authorRequest.authenticateAs(author), adminRequest.authenticateAs(admin)])
      const path = `/api/v1/posts/${experience.id}/proof`
      await authorRequest.post(path).send({ contentBase64 }).expect(204)
      const download = await adminRequest.get(`${path}/file`).expect(200)
      const proofId = download.headers['x-proof-id']
      await adminRequest.post(`${path}/verify`).send({ proofId }).expect(204)

      const jobs = await captureAddedPublicationEffectsForScopes([experience.id], () =>
        mergeTopicIdsForTest(admin, source.id, destination.id),
      )

      expect(await getPostExperienceTopicIds(experience.id)).toEqual([destination.id])
      const { body } = await adminRequest.get(path).expect(200)
      expect(body).toMatchObject({ hasProof: true, proofVerified: false })
      expect(JSON.parse(body.proofFacts)[0]).toMatchObject({ topic_ids: [destination.id] })
      await adminRequest.post(`${path}/verify`).send({ proofId }).expect(409)
      expect(
        jobs.some(job => job.reason === 'post_topics_changed' && job.scope.id === experience.id),
      ).toBe(true)
    },
  )
})
