import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { updateRewardsProgramStatusAttributes } from '@services/topics/rewards-program-statuses'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { getTopicByAny, updateTopic } from '@services/topics'
import { caches } from '@services/entity-cache/caches'
import { getRewardsProgramStatusAttributesCached } from '@services/topics/attributes-cached'
import { primeValkeyCache } from '@voucha/test-helpers/prime-valkey-cache'
import { beginTransaction, createTestUser, insertTestTopic } from '@voucha/test-helpers'

async function setup() {
  const admin = await createTestUser({ administrator: true })
  const request = createRequest()
  await request.authenticateAs(admin)
  const path = (id: string) => `/api/v1/topics/${id}`
  const status = (id: string) => `${path(id)}/rewards-program-status`
  const program = (id: string, value: string | null) =>
    request.patch(path(id)).send({ rewards_program_id: value }).expect(200)
  const link = (id: string, value: string) =>
    request.patch(status(id)).send({ lifetime_version_id: value }).expect(200)
  const lifetime = async (id: string) =>
    (await request.get(status(id)).expect(200)).body.rewards_program_status_attributes
      .lifetime_version_id
  async function create(topicType: 'rewards_program' | 'rewards_program_status') {
    const slug = `status-link-${crypto.randomUUID()}`
    const id = await insertTestTopic({ name: slug, slug, createdById: admin.id, topicType })
    if (topicType === 'rewards_program')
      await request
        .patch(`${path(id)}/rewards-program`)
        .send({ company_topic_id: null })
        .expect(200)
    else await request.patch(status(id)).send({ order_index: 1 }).expect(200)
    return id
  }
  const [old, next, source, target, replacement] = await Promise.all([
    create('rewards_program'),
    create('rewards_program'),
    create('rewards_program_status'),
    create('rewards_program_status'),
    create('rewards_program_status'),
  ])
  await Promise.all([program(source, old), program(target, old), program(replacement, next)])
  await link(source, target)
  expect(await lifetime(source)).toBe(target)
  return { admin, old, next, source, target, replacement, program, link, lifetime }
}

describe('status program changes', () => {
  it.each(['source', 'target'] as const)(
    'rejects a link when the %s moves after validation',
    async end => {
      const fixture = await setup()
      const { admin, source, target, next, program, lifetime } = fixture
      const owner = await getTopicByAny(source)
      if (!owner) throw new Error('Missing status fixture')
      await expect(
        observeTestPostgresQueryPools(
          'assertRewardsProgramStatusExists',
          () =>
            updateRewardsProgramStatusAttributes(admin, owner, {
              lifetime_version_id: target,
              order_index: 7,
            }),
          async () => {
            await program(fixture[end], next)
          },
        ),
      ).rejects.toMatchObject({
        status: 422,
        message: 'lifetime_version_id must reference a status from the same rewards program',
      })
      expect(await lifetime(source)).toBeNull()
      expect((await getRewardsProgramStatusAttributesCached(owner))?.order_index).toBe(1)
    },
  )
  it('preserves omitted fields when changing the order, clearing and restoring the link', async () => {
    const { admin, source, target } = await setup()
    const owner = await getTopicByAny(source)
    if (!owner) throw new Error('Missing status fixture')
    const update = (attributes: { order_index?: number; lifetime_version_id?: string | null }) =>
      updateRewardsProgramStatusAttributes(admin, owner, attributes)
    expect(await update({ order_index: 7 })).toMatchObject({
      lifetime_version_id: target,
      order_index: 7,
    })
    expect(await update({ lifetime_version_id: null })).toMatchObject({
      lifetime_version_id: null,
      order_index: 7,
    })
    expect(await update({ lifetime_version_id: target })).toMatchObject({
      lifetime_version_id: target,
      order_index: 7,
    })
  })
  it('clears its lifetime when the program changes', async () => {
    const { source, next, program, lifetime } = await setup()
    await program(source, next)
    expect(await lifetime(source)).toBeNull()
  })
  it('clears its lifetime when the program is removed', async () => {
    const { source, program, lifetime } = await setup()
    await program(source, null)
    expect(await lifetime(source)).toBeNull()
  })
  it('evicts a cached status pointing at the moved lifetime', async () => {
    const { source, target, next, program, lifetime } = await setup()
    await program(target, next)
    expect(await lifetime(source)).toBeNull()
  })
  it('evicts the reverse link after a skipSideEffects caller commits', async () => {
    const { admin, source, target, next, lifetime } = await setup()
    const [owner, version] = await Promise.all([getTopicByAny(source), getTopicByAny(target)])
    if (!owner || !version) throw new Error('Missing status fixture')
    const read = () => getRewardsProgramStatusAttributesCached(owner)
    await primeValkeyCache(caches.topic_attributes, source, read)
    await using query = await beginTransaction()
    await updateTopic(
      admin,
      version,
      { rewards_program_id: next },
      { query, skipSideEffects: true },
    )
    expect((await read())?.lifetime_version_id).toBe(target)
    await query.commit()
    expect(await lifetime(source)).toBeNull()
  })
  it('keeps a valid lifetime when the program is unchanged', async () => {
    const { old, source, target, program, lifetime } = await setup()
    await program(source, old)
    expect(await lifetime(source)).toBe(target)
  })
  it('allows the form to save the program then its new lifetime', async () => {
    const { source, next, replacement, program, link, lifetime } = await setup()
    await program(source, next)
    expect(await lifetime(source)).toBeNull()
    await link(source, replacement)
    expect(await lifetime(source)).toBe(replacement)
  })
})
