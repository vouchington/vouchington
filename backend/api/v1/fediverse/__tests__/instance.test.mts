import { describe, expect, it, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import {
  getTestFediverseInstanceIntegrationStatus,
  insertTestFediverseInstanceExtension,
} from '@voucha/test-helpers/entities/fediverse-instances'
import type { PrivateUser } from '@services/users/types'

describe('GET /api/v1/fediverse/instances/:id', () => {
  let admin: PrivateUser

  beforeAll(async () => {
    admin = await createTestUser({ administrator: true })
  })

  it('resolves an instance slug and returns its hostname election', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      user: admin,
      topic_type: 'fediverse_instance',
      hostname: `slug-${random}.example.com`,
    })
    await insertTestFediverseInstanceExtension({ topicId: topic.id })
    const response = await createRequest()
      .get(`/api/v1/fediverse/instances/${topic.slug}`)
      .expect(200)
    expect(response.body.topic.id).toBe(topic.id)
    expect(response.body.hostname_election.id).toBe(response.body.topic.hostname.id)
  })

  it('returns 404 for a nonexistent id', async () => {
    await createRequest()
      .get('/api/v1/fediverse/instances/00000000-0000-0000-0000-000000000000')
      .expect(404)
  })

  it('returns 404 for a topic that is not a fediverse_instance', async () => {
    const topic = await createTestTopic({ user: admin })

    await createRequest().get(`/api/v1/fediverse/instances/${topic.id}`).expect(404)
  })

  it('returns the topic, fediverse_instance attributes, and topic_election for a valid instance', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      user: admin,
      topic_type: 'fediverse_instance',
      hostname: `detail-${random}.example.com`,
    })
    await insertTestFediverseInstanceExtension({
      topicId: topic.id,
      software: 'mastodon',
      openRegistrations: true,
    })

    const response = await createRequest()
      .get(`/api/v1/fediverse/instances/${topic.id}`)
      .expect(200)

    expect(response.body.topic.id).toBe(topic.id)
    expect(response.body.fediverse_instance).toMatchObject({
      software: 'mastodon',
      is_open_for_registrations: true,
    })
    expect(response.body.fediverse_instance).not.toHaveProperty('nodeinfo_raw')
    expect(response.body.fediverse_instance).not.toHaveProperty('integration_status')
    expect(response.body.topic_election).toBeDefined()
  })
})

describe('Fediverse instance integration decisions', () => {
  let admin: PrivateUser
  let member: PrivateUser

  beforeAll(async () => {
    admin = await createTestUser({ administrator: true })
    member = await createTestUser()
  })

  async function createTestInstanceTopic(hostnamePrefix: string): Promise<string> {
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      user: admin,
      topic_type: 'fediverse_instance',
      hostname: `${hostnamePrefix}-${random}.example.com`,
    })
    await insertTestFediverseInstanceExtension({ topicId: topic.id })
    return topic.id
  }

  it('limits status reads to administrators before resolving the instance', async () => {
    const topicId = await createTestInstanceTopic('admin-read')
    const url = `/api/v1/admin/fediverse/instances/${topicId}/integration-status`
    await createRequest().get(url).expect(401)
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    for (const viewer of [member, moderator]) {
      const request = createRequest()
      await request.authenticateAs(viewer)
      await request.get(url).expect(403)
      await request.get('/api/v1/admin/fediverse/instances/invalid/integration-status').expect(403)
    }
    const request = createRequest()
    await request.authenticateAs(admin)
    await request.get('/api/v1/admin/fediverse/instances/invalid/integration-status').expect(422)
    const other = await createTestTopic({ user: admin })
    await request
      .get(`/api/v1/admin/fediverse/instances/${other.id}/integration-status`)
      .expect(404)
  })

  it('reads current decisions privately without exposing reasons or changing public attributes', async () => {
    const topicId = await createTestInstanceTopic('private-status')
    const url = `/api/v1/admin/fediverse/instances/${topicId}/integration-status`
    const detail = `/api/v1/fediverse/instances/${topicId}`
    const request = createRequest()
    await request.authenticateAs(admin)
    const initial = await request.get(url).expect(200)
    expect(initial.body).toEqual({ topic_id: topicId, integration_status: 'allowed' })
    for (const status of ['blocked', 'allowed']) {
      await request
        .post(`${detail}/integration-changes`)
        .send({ integration_status: status, reason: 'private decision' })
        .expect(200)
      const response = await request.get(url).expect(200)
      expect(response.body).toEqual({ topic_id: topicId, integration_status: status })
      expect(response.headers['cache-control']).toContain('no-store')
      const publicResponse = await createRequest().get(detail).expect(200)
      expect(publicResponse.body.fediverse_instance).not.toHaveProperty('integration_status')
      expect(publicResponse.body).not.toHaveProperty('integration_status')
    }
  })

  it('rejects a non-administrator and leaves the stored status unchanged', async () => {
    const topicId = await createTestInstanceTopic('route-forbidden')
    const request = createRequest()
    await request.authenticateAs(member)

    await request
      .post(`/api/v1/fediverse/instances/${topicId}/integration-changes`)
      .send({ integration_status: 'blocked' })
      .expect(403)

    const status = await getTestFediverseInstanceIntegrationStatus(topicId)
    expect(status).toBe('allowed')
  })

  it('updates the status for an administrator', async () => {
    const topicId = await createTestInstanceTopic('route-admin')
    const request = createRequest()
    await request.authenticateAs(admin)

    const response = await request
      .post(`/api/v1/fediverse/instances/${topicId}/integration-changes`)
      .send({ integration_status: 'blocked', reason: 'spam' })
      .expect(200)

    expect(response.body.integration_status).toBe('blocked')

    const status = await getTestFediverseInstanceIntegrationStatus(topicId)
    expect(status).toBe('blocked')
  })

  it('lets an administrator unblock a server', async () => {
    const topicId = await createTestInstanceTopic('route-unblock')
    const request = createRequest()
    await request.authenticateAs(admin)
    const url = `/api/v1/fediverse/instances/${topicId}/integration-changes`

    await request.post(url).send({ integration_status: 'blocked' }).expect(200)
    await request.post(url).send({ integration_status: 'allowed' }).expect(200)

    expect(await getTestFediverseInstanceIntegrationStatus(topicId)).toBe('allowed')
  })

  it('returns 422 for an invalid integration_status value', async () => {
    const topicId = await createTestInstanceTopic('route-invalid')
    const request = createRequest()
    await request.authenticateAs(admin)

    await request
      .post(`/api/v1/fediverse/instances/${topicId}/integration-changes`)
      .send({ integration_status: 'not-a-real-status' })
      .expect(422)
  })
})
