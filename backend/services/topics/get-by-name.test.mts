import { describe, it, expect } from 'vitest'
import { getTopicByName, isTopicKeyReserved } from './get-by-name.mts'
import { createTopic } from './create.mts'
import {
  createTestTopic,
  createTestUser,
  createRandomString,
  mergeTopicForTest,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

function rand(): string {
  return createRandomString(8)
}

describe('isTopicKeyReserved', () => {
  it('returns true for an existing topic slug', async () => {
    const admin = (await createTestUser({ administrator: true })) as PrivateUser
    const slug = `tse-${rand()}`
    await createTopic(admin, WEB_PROVENANCE, {
      name: `Slug Exists ${rand()}`,
      slug,
      topic_type: 'topic',
    })
    expect(await isTopicKeyReserved('slug', slug)).toBe(true)
  })

  it('keeps a merged source’s keys reserved while hiding it from active name lookup', async () => {
    const user = await createTestUser({ administrator: true })
    const source = await createTestTopic({ user })
    const destination = await createTestTopic({ user })
    await mergeTopicForTest(source.id, destination.id, user.id)

    const name = source.name.toUpperCase()
    expect(await isTopicKeyReserved('slug', source.slug)).toBe(true)
    expect(await isTopicKeyReserved('name', name)).toBe(true)
    expect(await getTopicByName(name)).toBeNull()
  })

  it('returns false for a nonexistent slug', async () => {
    expect(await isTopicKeyReserved('slug', `nonexistent-${rand()}`)).toBe(false)
  })
})

describe('getTopicByName', () => {
  it('returns the matching topic row case-insensitively', async () => {
    const admin = (await createTestUser({ administrator: true })) as PrivateUser
    const name = `Get By Name ${rand()}`
    const slug = `gbn-${rand()}`
    const created = await createTopic(admin, WEB_PROVENANCE, { name, slug, topic_type: 'topic' })

    const row = await getTopicByName(name.toUpperCase())
    expect(row).not.toBeNull()
    expect(row).toMatchObject({ id: created.id, name, slug, topic_type: 'topic' })
  })

  it('returns null for an unknown name', async () => {
    expect(await getTopicByName(`Unknown Topic ${rand()}`)).toBeNull()
  })
})
