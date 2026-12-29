import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestTopic } from '@voucha/test-helpers'
import { mergeTopicForTest } from '@voucha/test-helpers/entities/topics/deletion'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { resolveTopic } from './resolve-topic.mts'

describe('merged topic references', () => {
  it('resolves a cached source id to its destination after a fixture merge', async () => {
    const user = await createTestUser()
    const insert = (slug: string) => insertTestTopic({ name: slug, slug, createdById: user.id })
    const source = await insert(`source-${crypto.randomUUID()}`)
    const destination = await insert(`destination-${crypto.randomUUID()}`)

    expect(await settleCacheFills(() => resolveTopic(source))).toMatchObject({ id: source })
    await mergeTopicForTest(source, destination, user.id)
    expect(await resolveTopic(source)).toMatchObject({ id: destination })
  })
})
