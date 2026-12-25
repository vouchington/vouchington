import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestFediverseInstance,
  insertTestFediverseInstanceIntegrationChange,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import {
  createTopic,
  createTopicMergeOperation,
  getTopicByAny,
  updateTopic,
} from '@services/topics'
import type { PrivateUser } from '@services/users/types'
import { isFediverseServerBlocked } from './is-server-blocked.mts'

const uniqueHostname = () => `${randomUUID()}.example`
const refusal = { status: 409, code: 'fediverse_server_blocked' }

async function createServer(status?: 'allowed' | 'blocked') {
  const hostname = uniqueHostname()
  const topicId = await insertTestFediverseInstance(hostname, status)
  return { hostname, topic: (await getTopicByAny(topicId))! }
}

describe('a blocked fediverse server', () => {
  let admin: PrivateUser

  beforeAll(async () => {
    admin = await createTestUser({ administrator: true })
  })

  it('cannot be merged into another server', async () => {
    const [blocked, allowed] = await Promise.all([createServer('blocked'), createServer()])

    await expect(
      createTopicMergeOperation(admin, blocked.topic, allowed.topic),
    ).rejects.toMatchObject(refusal)
    expect(await isFediverseServerBlocked(blocked.hostname)).toBe(true)
  })

  it('can take in the topic of an allowed server', async () => {
    const [blocked, allowed] = await Promise.all([createServer('blocked'), createServer()])

    await expect(
      createTopicMergeOperation(admin, allowed.topic, blocked.topic),
    ).resolves.toMatchObject({ status: 'queued' })
  })

  it.each([
    ['another hostname', () => ({ hostname: uniqueHostname() })],
    ['no hostname', () => ({ hostname: null })],
    ['another type', () => ({ topic_type: 'topic' as const })],
  ])('cannot be given %s', async (_, buildChanges) => {
    const { hostname, topic } = await createServer('blocked')

    await expect(updateTopic(admin, topic, buildChanges())).rejects.toMatchObject(refusal)
    expect(await isFediverseServerBlocked(hostname)).toBe(true)
  })

  it('can be renamed, with its hostname and type sent unchanged', async () => {
    const { hostname, topic } = await createServer('blocked')
    const name = `Renamed ${randomUUID()}`

    await expect(
      updateTopic(admin, topic, { name, hostname, topic_type: 'fediverse_instance' }),
    ).resolves.toMatchObject({ name })
  })

  it('can move once an admin allows it', async () => {
    const { topic } = await createServer('blocked')
    await insertTestFediverseInstanceIntegrationChange({
      topicId: topic.id,
      integrationStatus: 'allowed',
    })

    await expect(updateTopic(admin, topic, { hostname: uniqueHostname() })).resolves.toMatchObject({
      id: topic.id,
    })
  })

  it('stays blocked when staff made its topic by hand', async () => {
    const hostname = uniqueHostname()
    const slug = `server-${randomUUID()}`
    const topic = await createTopic(admin, WEB_PROVENANCE, {
      name: slug,
      slug,
      topic_type: 'fediverse_instance',
      hostname,
    })
    await insertTestFediverseInstanceIntegrationChange({
      topicId: topic.id,
      integrationStatus: 'blocked',
    })

    expect(await isFediverseServerBlocked(hostname)).toBe(true)
  })
})
