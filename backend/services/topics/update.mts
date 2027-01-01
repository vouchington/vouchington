import { setTopicExperienceFacet } from './experience-facet.mts'
import type { PrivateUser } from '@services/users/types'
import type { CreateTopicUpdates, Topic } from './types.mts'
import { beginTransaction, write, withTransactionOptions } from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import { getTopicByAny } from './get.mts'
import { clearMismatchedLifetimeVersions } from './rewards-program-statuses.mts'
import { ensureTopicTypeAttributes } from './ensure-type-attributes.mts'
import assert from 'http-assert'
import { currentUserCanUpdateTopic } from './authorization.mts'
import { invalidate } from '@services/entity-cache'
import { addEntityBloomKeys } from '@services/entity-cache/bloom-filter-repair'
import { normalizeKey } from '@ts-shared/utils/strings'
import { enqueueOnTopicUpdated } from '@queues/entity-listeners/enqueues'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { assertEditKeepsServerBlock } from './assert-server-block-kept.mts'
import { setTopicHostnameLink } from './hostname-link.mts'
import { prepareHostnameForOwnedMutation } from './resolve-hostname.mts'
import sql from 'sql-template-strings'
import { createTopicRevision } from '@services/topic-revisions'
import { buildTopicRevisionChanges } from './update-revision-changes.mts'
import {
  appendTopicUpdateFields,
  assertValidTopicFieldUpdates,
  hasTopicFieldUpdates,
} from './update-fields.mts'
import { createTopicAliases, finalizeClaimedTopicAliases } from './aliases.mts'
import { enqueueSyncMediaDeliveryRegistryImages } from '@queues/notifications/enqueues'
import {
  syncImageSurfacePlacement,
  assertImageDeliveryTransaction,
} from '@services/media-delivery-safety'

type UpdateTopicOptions = QueryOptions & { allowTypeChange?: boolean } & (
    | { skipSideEffects: true }
    | { skipSideEffects?: false; query?: never; client?: never }
  )

export const updateTopic = async (
  updater: PrivateUser,
  topic: Topic,
  changes: Partial<CreateTopicUpdates>,
  { skipSideEffects = false, allowTypeChange = false, ...queryOptions }: UpdateTopicOptions = {},
) => {
  assert(currentUserCanUpdateTopic(updater), 403, 'Forbidden')
  let claimedAliases: Awaited<ReturnType<typeof createTopicAliases>> = []
  let changedImageIds: readonly string[] = []
  async function updateInStore(query: TransactionQuery) {
    const options = { query }
    const hasUpdates = hasTopicFieldUpdates(changes)
    if (hasUpdates) {
      await assertValidTopicFieldUpdates(topic, changes, allowTypeChange, options)
      let resolvedHostnameId: string | null | undefined
      if (changes.hostname !== undefined) {
        resolvedHostnameId = await prepareHostnameForOwnedMutation(
          updater.id,
          changes.hostname,
          query,
        )
      }
      if (changes.hostname !== undefined || changes.topic_type !== undefined) {
        await assertEditKeepsServerBlock(query, topic.id, {
          hostnameId: resolvedHostnameId,
          topicType: changes.topic_type,
        })
      }
      const { logo_image_id: logoImageId, hero_image_id: heroImageId } = changes
      if (logoImageId !== undefined || heroImageId !== undefined) {
        assertImageDeliveryTransaction(query)
        // lock-reason: prevents: concurrent image edits making conflicting placement decisions on the same topic, and placing an image on a topic as it is merged or deleted; writer: updateTopic, processTopicMergeOperationPage, disableAndHideSource
        const { rows: activeTopics } = await query<{
          id: string
          logo_image_id: string | null
          hero_image_id: string | null
        }>(sql`
          /* updateTopic:lockActiveImageOwner */
          SELECT id, logo_image_id, hero_image_id FROM topics
          WHERE id = ${topic.id} AND deleted_at IS NULL AND merged_into_topic_id IS NULL
          FOR UPDATE
        `)
        assert(activeTopics.length === 1, 409, 'Topic was merged or deleted')
        const activeTopic = activeTopics[0]!
        changedImageIds = [
          ...(logoImageId !== undefined ? [activeTopic.logo_image_id, logoImageId] : []),
          ...(heroImageId !== undefined ? [activeTopic.hero_image_id, heroImageId] : []),
        ].filter((id): id is string => Boolean(id))
        if (logoImageId !== undefined) {
          await syncImageSurfacePlacement(
            { surfaceKind: 'topic-logo-image', topicId: topic.id },
            logoImageId,
            logoImageId ? updater.id : null,
            query,
          )
        }
        if (heroImageId !== undefined) {
          await syncImageSurfacePlacement(
            { surfaceKind: 'topic-hero-image', topicId: topic.id },
            heroImageId,
            heroImageId ? updater.id : null,
            query,
          )
        }
      }

      const updateQuery = sql`/* updateTopicInStore */ UPDATE topics SET updated_by_id = ${updater.id}`
      appendTopicUpdateFields(updateQuery, changes)
      if (changes.hostname !== undefined) {
        await setTopicHostnameLink(topic.id, resolvedHostnameId ?? null, options)
      }

      updateQuery.append(sql` WHERE id = ${topic.id}
        RETURNING NEW.topic_type = 'rewards_program_status'
          AND OLD.rewards_program_topic_id IS DISTINCT FROM NEW.rewards_program_topic_id
          AS status_program_changed`)
      const { rows } = await write<{ status_program_changed: boolean }>(updateQuery, options)
      if (rows[0]?.status_program_changed) await clearMismatchedLifetimeVersions(query, topic.id)
      if (changes.topic_type !== undefined)
        await ensureTopicTypeAttributes(topic.id, changes.topic_type, query)

      if (changes.slug !== undefined) {
        claimedAliases = await createTopicAliases(topic.id, [topic.slug, changes.slug], {
          ...options,
          skipSideEffects: true,
        })
      }

      const revisionChanges = buildTopicRevisionChanges(topic, changes, resolvedHostnameId)
      if (Object.keys(revisionChanges).length > 0) {
        await createTopicRevision(topic.id, 'update', revisionChanges, updater.id, options)
      }
    }

    if (changes.experience_template_key !== undefined) {
      await setTopicExperienceFacet(topic.id, changes.experience_template_key, options)
    }
    return getTopicByAny(topic.id, options)
  }
  let topic2
  if (queryOptions.query || queryOptions.client) {
    topic2 = await withTransactionOptions(queryOptions, updateInStore)
  } else {
    await using query = await beginTransaction()
    topic2 = await updateInStore(query)
    await query.commit()
    if (changedImageIds.length > 0) {
      void enqueueSyncMediaDeliveryRegistryImages(changedImageIds)
    }
  }
  if (skipSideEffects) {
    return topic2
  }

  if (changes.name !== undefined) await addEntityBloomKeys('topics', [normalizeKey(changes.name)])
  if (changes.slug !== undefined) {
    await finalizeClaimedTopicAliases(topic.id, claimedAliases)
    if (changes.name !== undefined) await invalidate.topics(topic.id, topic.name)
  } else {
    await invalidate.topics(topic.id, topic.slug, topic.name)
  }
  if (topic.hostname_id || topic2?.hostname_id) {
    await invalidate.url_hostnames(topic.hostname_id, topic2?.hostname_id)
  }
  await awaitReportedEnqueueAdmission(() => enqueueOnTopicUpdated(topic.id, updater.id))
  return topic2
}
