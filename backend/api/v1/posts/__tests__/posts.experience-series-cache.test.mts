import { describe, expect, it } from 'vitest'
import { caches } from '@services/entity-cache/caches'
import { getExperienceSeriesMembership } from '@services/posts/experience-series-membership'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestTopic,
} from '@voucha/test-helpers'

describe('experience series membership cache', () => {
  it('refreshes both the original and new member on the first follow-up and drops a deleted member', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const request = createRequest()
    await request.authenticateAs(author)
    const topic = await insertTestTopic({
      name: `Series cache ${author.id}`,
      slug: `series-cache-${author.id}`,
      createdById: author.id,
    })
    const experience = {
      post_type: 'experience',
      title: 'Application update',
      markdown: 'I received an update about the application.',
      experience_template_key: null,
      structured_data: {
        topic_ids: [topic],
        outcome_text: 'Received an update',
        application_date: '2026-11-02',
      },
    }
    const first = await request.post('/api/v1/posts').send(experience).expect(201)
    const anchor: string = first.body.post.id
    expect(await getExperienceSeriesMembership([anchor])).toEqual([{ inSeries: false }])
    // A recent publication may suppress asynchronous fills. Ensure both writes see a warm key.
    await caches.experience_series_membership.set(anchor, { inSeries: false })
    const next = await request
      .post('/api/v1/posts')
      .send({ ...experience, title: 'Application accepted', follow_up_to_post_id: anchor })
      .expect(201)
    const member: string = next.body.post.id
    expect(await getExperienceSeriesMembership([anchor, member])).toEqual([
      { inSeries: true },
      { inSeries: true },
    ])
    await caches.experience_series_membership.set(member, { inSeries: true })
    await request.delete(`/api/v1/posts/${member}`).expect(204)
    expect(await getExperienceSeriesMembership([anchor, member])).toEqual([
      { inSeries: true },
      { inSeries: false },
    ])
  })
})
