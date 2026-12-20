import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestTopic,
} from '@voucha/test-helpers'
import type { ExperienceSeriesMember } from '@voucha/types/entities/experience'
import { getPostNotificationSnapshot } from '@services/notifications/reconcile-post-snapshot'
import { insertPostNotificationBatch } from '@services/notifications/reconcile-post-writes'
import { approveTestPost } from '@voucha/test-helpers/entities/post-clearance'
import { insertTestPostSlugsInOneMillisecond } from '@voucha/test-helpers/entities/posts'
import { seedExperienceSeriesMembers } from '@voucha/test-helpers/experience-series-members'
import { streamBookmarks } from '@services/account-data-requests/stream-bookmarks'
import { writeExportFiles } from '@services/account-data-requests/export'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseCsvRows } from '@modules/csv'

describe('experience series', () => {
  it('rejects a follow-up ID for the RSS-backed link workflow before resolving its source', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const request = createRequest()
    await request.authenticateAs(author)

    const response = await request
      .post('/api/v1/posts')
      .send({
        post_type: 'link',
        rss_feed_item_id: crypto.randomUUID(),
        follow_up_to_post_id: crypto.randomUUID(),
      })
      .expect(422)
    expect(response.body.message).toBe('Unsupported fields for this post workflow')
  })

  it('appends across topics, omits deleted members, and reads five entries in each direction', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const [firstTopic, secondTopic] = await Promise.all([
      insertTestTopic({
        name: `First series topic ${author.id}`,
        slug: `series-first-${author.id}`,
        createdById: author.id,
      }),
      insertTestTopic({
        name: `Second series topic ${author.id}`,
        slug: `series-second-${author.id}`,
        createdById: author.id,
      }),
    ])
    const request = createRequest()
    await request.authenticateAs(author)

    const createExperience = experienceCreator(request, firstTopic)
    const first = await createExperience('Series experience 0', undefined, secondTopic)
    const anonymous = createRequest()
    const standalone = await anonymous
      .get(`/api/v1/posts?post_types=experience&creator=${author.id}&limit=1`)
      .expect(200)
    expect(standalone.body.posts[first].experience_series_preview).toBeUndefined()
    expect(standalone.headers['cache-control']).toMatch(/^public(?:,|$)/)

    const second = await createExperience('Series experience 1', first)
    const members = [first, second, ...(await seedExperienceSeriesMembers(first, author.id, 11))]
    // The author can pick any earlier member. It still appends to the existing series.
    const followUp = await createExperience('Series experience 13', second)
    members.push(followUp)
    await request.delete(`/api/v1/posts/${members[3]}`).expect(204)
    const anchor = members[7]
    const latestNextSlug = await insertTestPostSlugsInOneMillisecond(members[8])
    const detail = await anonymous.get(`/api/v1/posts/${anchor}`).expect(200)
    const neighborIds = (rows: ExperienceSeriesMember[]) => rows.map(row => row.id)
    expect(neighborIds(detail.body.post.experience_series_neighbors.previous)).toEqual([
      members[6],
      members[5],
      members[4],
      members[2],
      members[1],
    ])
    expect(neighborIds(detail.body.post.experience_series_neighbors.next)).toEqual(
      members.slice(8, 13),
    )
    expect(detail.body.post.experience_series_neighbors.next[0].slug).toBe(latestNextSlug)
    expect(detail.body.post.can_add_experience_follow_up).toBeUndefined()

    const search = await request
      .get(`/api/v1/posts?post_types=experience&creator=${author.id}`)
      .expect(200)
    expect(neighborIds(search.body.posts[anchor].experience_series_preview)).toEqual(
      members.slice(-5).toReversed(),
    )
    const publicList = await anonymous
      .get(`/api/v1/posts?post_types=experience&creator=${author.id}`)
      .expect(200)
    expect(publicList.body.posts[anchor].experience_series_preview).toHaveLength(5)
    expect(publicList.headers['cache-control']).toBe('private, no-store')
    await request.patch(`/api/v1/posts/${first}`).send({ is_anonymous: true }).expect(422)
  })

  it('delivers by series follow and subscription after the first post is deleted', async () => {
    const [author, follower, subscriber, saver] = await Promise.all([
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    ])
    const [authorRequest, followerRequest, subscriberRequest, saverRequest] = [
      createRequest(),
      createRequest(),
      createRequest(),
      createRequest(),
    ] as const
    const [topic] = await Promise.all([
      insertTestTopic({
        name: `Delivery series ${author.id}`,
        slug: `series-delivery-${author.id}`,
        createdById: author.id,
      }),
      authorRequest.authenticateAs(author),
      followerRequest.authenticateAs(follower),
      subscriberRequest.authenticateAs(subscriber),
      saverRequest.authenticateAs(saver),
    ])
    const createExperience = experienceCreator(authorRequest, topic)
    const first = await createExperience('My application report')
    const second = await createExperience('The application is under review', first)
    const firstSeries = `/api/v1/bookmarks/experience_series/${first}`
    await Promise.all([
      followerRequest.put(`${firstSeries}/follow`).expect(200),
      subscriberRequest.put(`${firstSeries}/subscribe`).expect(200),
      subscriberRequest.put(`/api/v1/bookmarks/post/${first}/subscribe`).expect(200),
      saverRequest.put(`/api/v1/bookmarks/post/${second}/save`).expect(200),
    ])
    expect(await exportSeriesBookmarkTargets(follower.id, 'follow')).toEqual([first])
    const subscriptions = await readBookmarkExport(subscriber.id)
    expect(subscriptions).toHaveLength(2)
    expect(subscriptions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          object_type: 'experience_series',
          predicate: 'subscribe',
          object_id: first,
        }),
        expect.objectContaining({ object_type: 'post', predicate: 'subscribe', object_id: first }),
      ]),
    )
    await authorRequest.delete(`/api/v1/posts/${first}`).expect(204)
    const followUp = await createExperience('The application was approved', second)
    const feed = '/api/v1/feeds/posts/any?sort=new'
    const survivingSeries = `/api/v1/bookmarks/experience_series/${second}`
    const [followerFeed, subscriberFeed, saverFeed, followerState, subscriberState, snapshot] =
      await Promise.all([
        followerRequest.get(feed).expect(200),
        subscriberRequest.get(feed).expect(200),
        saverRequest.get(feed).expect(200),
        followerRequest.get(survivingSeries).expect(200),
        subscriberRequest.get(survivingSeries).expect(200),
        getPostNotificationSnapshot(followUp),
      ])
    expect(followerFeed.body.posts).toHaveProperty(followUp)
    expect(subscriberFeed.body.posts).not.toHaveProperty(followUp)
    expect(saverFeed.body.posts).not.toHaveProperty(followUp)
    expect(followerState.body.bookmarks).toEqual({ follow: true })
    expect(subscriberState.body.bookmarks).toEqual({ subscribe: true })
    expect(await exportSeriesBookmarkTargets(follower.id, 'follow')).toEqual([second])
    expect(snapshot).not.toBeNull()
    const recipients = await insertPostNotificationBatch(snapshot!, { afterUserId: null, limit: 5 })
    expect(recipients.map(row => row.user_id)).toEqual([subscriber.id])
    await followerRequest.delete(`${survivingSeries}/follow`).expect(204)
    const unfollowedFeed = await followerRequest.get(feed).expect(200)
    expect(unfollowedFeed.body.posts).not.toHaveProperty(followUp)
    await Promise.all([
      authorRequest.delete(`/api/v1/posts/${second}`).expect(204),
      authorRequest.delete(`/api/v1/posts/${followUp}`).expect(204),
    ])
    expect(await exportSeriesBookmarkTargets(subscriber.id, 'subscribe')).toEqual([null])
  })

  it.each(['oldest', 'newest'] as const)(
    'keeps the subscription until retention when the %s member is deleted first',
    async order => {
      const [author, subscriber] = await Promise.all([
        createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
        createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      ])
      const authorRequest = createRequest()
      const subscriberRequest = createRequest()
      const [topic] = await Promise.all([
        insertTestTopic({
          name: `Deletion series ${author.id}`,
          slug: `series-deletion-${author.id}`,
          createdById: author.id,
        }),
        authorRequest.authenticateAs(author),
        subscriberRequest.authenticateAs(subscriber),
      ])
      const createExperience = experienceCreator(authorRequest, topic)
      const original = await createExperience('My application report')
      const update = await createExperience('My application update', original)
      await subscriberRequest
        .put(`/api/v1/bookmarks/experience_series/${original}/subscribe`)
        .expect(200)
      const [removed, remaining] = order === 'oldest' ? [original, update] : [update, original]
      await authorRequest.delete(`/api/v1/posts/${removed}`).expect(204)
      expect(await exportSeriesBookmarkTargets(subscriber.id, 'subscribe')).toEqual([remaining])
      await authorRequest.delete(`/api/v1/posts/${remaining}`).expect(204)
      expect(await exportSeriesBookmarkTargets(subscriber.id, 'subscribe')).toEqual([null])
    },
  )

  it('restricts follow-ups to the author and preserves anonymity', async () => {
    const [author, stranger] = await Promise.all([
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    ])
    const topic = await insertTestTopic({
      name: `Anonymous series ${author.id}`,
      slug: `series-anonymous-${author.id}`,
      createdById: author.id,
    })
    const authorRequest = createRequest()
    const strangerRequest = createRequest()
    await Promise.all([
      authorRequest.authenticateAs(author),
      strangerRequest.authenticateAs(stranger),
    ])
    const experience = {
      post_type: 'experience',
      title: 'Anonymous series experience',
      markdown: 'I received an update about my application.',
      is_anonymous: true,
      experience_template_key: null,
      structured_data: {
        topic_ids: [topic],
        outcome_text: 'Received an update',
        application_date: '2026-11-02',
      },
    }
    const first = await authorRequest.post('/api/v1/posts').send(experience)
    expect({ status: first.status, body: first.body }).toMatchObject({ status: 201 })
    const followUp = { ...experience, follow_up_to_post_id: first.body.post.id }
    await strangerRequest.post('/api/v1/posts').send(followUp).expect(404)
    await authorRequest
      .post('/api/v1/posts')
      .send({ ...followUp, is_anonymous: false })
      .expect(422)
    const second = await authorRequest.post('/api/v1/posts').send(followUp).expect(201)
    await Promise.all([approveTestPost(first.body.post.id), approveTestPost(second.body.post.id)])
    const detail = await createRequest().get(`/api/v1/posts/${second.body.post.id}`).expect(200)
    expect(detail.body.post.created_by_id).toBeNull()
    const previous = { id: first.body.post.id, title: experience.title, slug: expect.any(String) }
    expect(detail.body.post.experience_series_neighbors.previous).toEqual([
      { ...previous, declared_language: null, lingua_rs_detected_language: null },
    ])
  })
})

async function exportSeriesBookmarkTargets(userId: string, predicate: 'follow' | 'subscribe') {
  const exported = streamBookmarks(userId).find(
    stream => stream.objectType === 'experience_series' && stream.predicate === predicate,
  )!.rows
  const targets: unknown[] = []
  for await (const row of exported) targets.push(row.object_id)
  return targets
}

async function readBookmarkExport(userId: string) {
  const dir = await mkdtemp(join(tmpdir(), 'voucha-series-export-'))
  const exportDir = join(dir, 'export')
  try {
    await writeExportFiles(userId, exportDir)
    return parseCsvRows(await readFile(join(exportDir, 'bookmarks.csv'), 'utf8'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function experienceCreator(authorRequest: ReturnType<typeof createRequest>, topic: string) {
  return async function createExperience(title: string, anchor?: string, topicId = topic) {
    const { body } = await authorRequest
      .post('/api/v1/posts')
      .send({
        post_type: 'experience',
        title,
        markdown: 'I received an update about my application.',
        experience_template_key: null,
        follow_up_to_post_id: anchor,
        structured_data: {
          topic_ids: [topicId],
          outcome_text: 'Received an update',
          application_date: '2026-11-02',
        },
      })
      .expect(201)
    const id = body.post.id as string
    await approveTestPost(id)
    return id
  }
}
