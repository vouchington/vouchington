import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  readAllQueueJobs,
  createTestTopic,
  createTestUser,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers'
import { runTestRssFeedHideLockRace } from '@voucha/test-helpers/rss-feed-hide-lock-race'
import { upsertUrlHostnames } from '../urls-hostnames/upsert.mts'
import { addUrl } from '../urls/upsert.mts'
import { addAdditionalHostname } from '../topics/additional-hostnames.mts'
import { getTopicByAny } from '../topics/get.mts'
import { getEntityRelationMetadataOrThrow } from '../entity-relations/metadata.mts'
import { writeEntityRelations } from '../entity-relations/write-relations.mts'
import { queryRssFeedBaseState } from '@voucha/test-helpers/data-stores/psql/views/view-rss-feed-current-states'
import { background } from '@queues/background/queues'
import { ENTITY_LISTENERS_TOPIC_DELETED_JOB } from '@queues/background/enqueues/entity-listeners-jobs'
import { disableAndHideSource } from './disable-and-hide-source.mts'

const landing = getEntityRelationMetadataOrThrow({
  subjectType: 'topic',
  objectType: 'url',
  predicate: 'landing_page',
})

describe('disableAndHideSource', () => {
  it.each(['additional', 'landing', 'additional-ancestor', 'landing-ancestor'] as const)(
    'hides the source after a freshly discovered %s hostname is attached',
    async kind => {
      const admin = await createTestUser({ administrator: true })
      const topic = await createTestTopic({ user: admin, topic_type: 'rss_feed' })
      const feed = await insertTestRssFeedDirect({ topicId: topic.id })
      const parent = `hide-scope-${crypto.randomUUID()}.test`
      await upsertUrlHostnames(admin.id, [parent])
      const child = `blog.${parent}`
      const url = (await addUrl(admin.id, `https://${child}/`))!
      await using owner = await beginTransaction()
      if (kind.startsWith('additional'))
        await addAdditionalHostname(topic.id, child, admin.id, { query: owner })
      else
        await writeEntityRelations(landing, admin, [{ subject: topic, object: { id: url.id } }], {
          skipBlockedHostnameGuard: true,
        })
      await runTestRssFeedHideLockRace({
        owner,
        hide: query => disableAndHideSource(feed.id, { query }),
      })
      expect(await getTopicByAny(topic.id)).toBeNull()
      expect(await queryRssFeedBaseState(feed.id)).toMatchObject({ is_enabled: false })
    },
  )

  it('admits one topic deletion only after the source hide commits', async () => {
    const topic = await createTestTopic({ topic_type: 'rss_feed' })
    const feed = await insertTestRssFeedDirect({ topicId: topic.id })
    const deletions = async () =>
      (await readAllQueueJobs(background)).filter(
        job =>
          job.name === ENTITY_LISTENERS_TOPIC_DELETED_JOB.name &&
          (job.data as { id: string }).id === topic.id,
      )

    await using query = await beginTransaction()
    await disableAndHideSource(feed.id, { query })
    expect(await deletions()).toHaveLength(0)
    await query.commit()
    expect(await deletions()).toMatchObject([{ data: { id: topic.id } }])
    await disableAndHideSource(feed.id)
    expect(await deletions()).toHaveLength(1)
  })
})
