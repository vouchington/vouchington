import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  beginTestFediverseInstanceBlock,
  createTestUser,
  insertTestFediverseInstance,
  insertTestFediverseInstanceIntegrationChange,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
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

  it.each([
    ['stays when it commits during an edit', true, refusal],
    [
      'makes an edit give up when it does not commit',
      false,
      { status: 409, message: 'The fediverse server is being updated. Try again.' },
    ],
  ])('%s', async (_, commits, expected) => {
    const { topic } = await createServer()
    await using block = await beginTestFediverseInstanceBlock(topic.id)

    const edit = updateTopic(admin, topic, { hostname: uniqueHostname() }).catch(
      (err: unknown) => err,
    )
    if (commits) {
      await waitForBlockedTestWriters(block, 'lockServerTopic', 1)
      await block.commit()
    }
    expect(await edit).toMatchObject(expected)
  })

  it('reports a failed lock as it is, not as a server being updated', async () => {
    const { topic } = await createServer()
    const failure = new Error('connection lost')
    const restore = runBeforePostgresStatementForTest('/* lockServerTopic */', async () => {
      throw failure
    })
    try {
      await expect(updateTopic(admin, topic, { hostname: uniqueHostname() })).rejects.toBe(failure)
    } finally {
      restore()
    }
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
