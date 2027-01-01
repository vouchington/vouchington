import sql from 'sql-template-strings'
import { assertFollowsAllowed } from './user-block.mts'
import type { BasicUser } from '@voucha/types/entities/user'
import { getEntityRelationMetadataOrThrow, type EntityRelationMetadata } from './metadata.mts'
import { enqueueNotificationReconcileForRelations } from './notification-reconcile.mts'
import {
  prepareUpsertEntityRelationOptions,
  type UpsertEntityRelationOptions,
} from './upsert-options.mts'
import { buildUpsertRelationQuery } from './remote-follow-cycle-query.mts'
import { buildBidirectionalInsertBody } from './build-bidirectional-insert-query.mts'
import {
  handleElectionVotes,
  type EntityIdentifier,
  type EntityRelation,
  type InternalEntityRelationMutationResult,
  type UpsertEntityTypes,
} from './upsert-helpers.mts'
import type { TransactionQuery } from '@data-stores/psql'
import {
  assertEntityRelationUpsertAllowed,
  assertEntityRelationUpsertAllowedInTransaction,
} from './assert-upsert-allowed.mts'
import { enqueueBulkFollowNotification } from '@queues/notifications/enqueues'
import { enqueueBulkCrawlUrls } from '@queues/crawler/enqueues'
import { enqueueBulkEvaluateRssFeedDiscoverability } from '@queues/rss-feed-maintenance/enqueues/discoverability'
import { maintainBookmarkBloomForRelations } from './bookmark-bloom-maintenance.mts'
import { enqueueRssFeedDiscoverabilityForPublisherTypeRelations } from './enqueue-rss-discoverability-for-publisher-relations.mts'
import { handleBidirectionalElectionVotes } from './handle-bidirectional-election-votes.mts'
import { runRelationPublicationMutation } from './publication-mutation.mts'
import { insertBidirectionalRelationRows } from './insert-bidirectional-rows.mts'
import { runRelationTransaction } from './run-relation-transaction.mts'
import { conflictOnRelationDeadlock } from './relation-deadlock.mts'
export type { UpsertEntityTypes, EntityIdentifier, EntityRelation }
export type { UpsertEntityRelationOptions } from './upsert-options.mts'
export { assertEntityRelationUpsertAllowed } from './assert-upsert-allowed.mts'
export const upsertEntityRelation = async (
  creator: BasicUser | null,
  relation: EntityRelationMetadata,
  subject: UpsertEntityTypes | EntityIdentifier,
  inputObjects: Array<UpsertEntityTypes | EntityIdentifier>,
  options?: UpsertEntityRelationOptions,
): Promise<EntityRelation[]> => {
  if (inputObjects.length === 0) return []
  const objects = [
    ...new Map(inputObjects.map(object => [object.id.toLowerCase(), object])).values(),
  ]
  const { deferredNotification, relationOptions, suppressNotificationReconcile } =
    prepareUpsertEntityRelationOptions(options)
  await assertEntityRelationUpsertAllowed(creator, relation, subject, objects, relationOptions)
  if (!relation.bidirectional || relation.subject_type !== relation.object_type) {
    const query = buildUpsertRelationQuery(relation, creator, subject, objects, relationOptions)
    // ast-grep-ignore: no-three-sequential-awaits -- both follow-ups read the written rows, and the bookmark filter is updated before the vote so a failed vote cannot leave a saved bookmark out of it
    const relations = await runRelationPublicationMutation(
      relationOptions,
      relation.table_name,
      'activate',
      objects.map(object => object.id),
      relation.subject_type === 'user' ? [subject.id] : [],
      async transactionQuery => {
        if (relation.table_name === 'relation__user__follow__user')
          await assertFollowsAllowed(
            transactionQuery,
            objects.map(object => ({ subject_id: subject.id, object_id: object.id })),
          )
        await assertEntityRelationUpsertAllowedInTransaction(
          transactionQuery,
          relation,
          subject,
          objects,
          relationOptions,
        )
        const { rows } = await transactionQuery<InternalEntityRelationMutationResult>(query)
        if (relation.table_name === 'relation__user__vouch__url' && relationOptions?.urlVouchNote) {
          await transactionQuery(sql`/* createUrlVouchNote */
            INSERT INTO url_vouch_notes (user_id, url_id, note)
            VALUES (${subject.id}, ${objects[0]!.id}, ${relationOptions.urlVouchNote})
            ON CONFLICT (user_id, url_id) DO UPDATE SET note = EXCLUDED.note
          `)
        }
        return rows
      },
    )
    await maintainBookmarkBloomForRelations(relation, relations)
    await handleElectionVotes(creator, relation, relations, relationOptions)
    // Remote-origin writes must not re-trigger outbound-destined enqueues and delivery loops.
    if (relationOptions?.origin !== 'remote') {
      await enqueueRssFeedDiscoverabilityForPublisherTypeRelations(relation, relations)
      if (!suppressNotificationReconcile) {
        if (deferredNotification) deferredNotification.set(relation, relations)
        else void enqueueNotificationReconcileForRelations(relation, relations)
      }
      if (
        relation.subject_type === 'user' &&
        relation.predicate === 'follow' &&
        relation.object_type === 'user'
      ) {
        // Only fresh or resurrected follows notify.
        const newlyActiveRelations = relations.filter(r => r.newly_active)
        if (newlyActiveRelations.length > 0) {
          void enqueueBulkFollowNotification(
            newlyActiveRelations.map(r => ({ followeeId: r.object_id, followerId: r.subject_id })),
          )
        }
      }
      if (relation.object_type === 'url' && relations.length > 0) {
        void enqueueBulkCrawlUrls(relations.map(r => ({ urlId: r.object_id })))
      }
      if (
        relation.subject_type === 'user' &&
        relation.predicate === 'follow' &&
        relation.object_type === 'rss_feed' &&
        relations.length > 0
      ) {
        void enqueueBulkEvaluateRssFeedDiscoverability(relations.map(r => r.object_id))
      }
    }
    return relations
  }
  const reverseRelation = getEntityRelationMetadataOrThrow({
    subjectType: relation.object_type,
    objectType: relation.subject_type,
    predicate: relation.predicate,
  })
  const body = buildBidirectionalInsertBody(
    relation,
    creator,
    subject.id,
    objects.map(object => object.id),
    relationOptions,
  )
  const run = async (transactionQuery: TransactionQuery) => {
    const insertQuery = sql`/* buildBidirectionalInsertQuery */`.append(body)
    const inserted = await insertBidirectionalRelationRows<InternalEntityRelationMutationResult>(
      () => transactionQuery(insertQuery),
    )
    await relationOptions?.postMutationGuard?.assertAllowed(transactionQuery)
    return inserted
  }
  const { relations, reverseRelations } = await conflictOnRelationDeadlock(() =>
    runRelationTransaction(relationOptions, run),
  )
  // Post-commit failures cannot roll back this committed transaction.
  await Promise.all([
    maintainBookmarkBloomForRelations(relation, relations),
    maintainBookmarkBloomForRelations(reverseRelation, reverseRelations),
  ])
  await handleBidirectionalElectionVotes(
    creator,
    relation,
    relations,
    reverseRelation,
    reverseRelations,
    relationOptions,
  )
  /* c8 ignore next -- bidirectional relations cannot be remote-actor-sourced. */
  if (relationOptions?.origin !== 'remote') {
    if (!suppressNotificationReconcile) {
      if (deferredNotification) deferredNotification.set(relation, relations)
      else void enqueueNotificationReconcileForRelations(relation, relations)
    }
    if (relation.object_type === 'url' && relations.length > 0) {
      void enqueueBulkCrawlUrls(relations.map(r => ({ urlId: r.object_id })))
    }
  }
  return relations
}
