import { randomUUID } from 'node:crypto'
import sql from 'sql-template-strings'
import type { TransactionQuery } from '@data-stores/psql'
import type {
  VoteBallotTable,
  VoteBallotEntityColumn,
} from '@data-stores/psql/config-driven/utils/election-schema-config'
import {
  entityRelationMetadatum,
  getEntityRelationVoteTableName,
} from '@voucha/types/entities/entity-relations-metadata'
import { createTestAgentModerationRetentionPage } from '../agent-moderation-retention-pages.mts'
import { createTestPost, createTestTopic } from './create-test-entities.mts'
import { getEntityRelation, insertEntityRelation } from './entity-relations.mts'
import { getTestEntityRelationVoteTable } from './entity-relation-fixture-tables.mts'
import { createTestRssFeedItemWithUrl, createTestRssFeedWithTiming } from './test-entities.mts'
import { createTestTopicAliasForCategoryMapping } from './topic-alias-category-mappings.mts'
import { insertTestUrlHostname } from './url-hostnames.mts'
import { insertTestUrl } from './urls.mts'
import { createTestUser } from './users.mts'

export async function createRetentionBallotParents() {
  const user = await createTestUser()
  const target = await createTestUser()
  const topic = await createTestTopic({ user })
  const post = await createTestPost({ user })
  const feed = await createTestRssFeedWithTiming(topic.id)
  const item = await createTestRssFeedItemWithUrl(feed)
  const hostname = `${randomUUID()}.example.com`
  const hostnameId = await insertTestUrlHostname({ hostname })
  const moderation = await createTestAgentModerationRetentionPage()
  return {
    userId: user.id,
    moderation,
    hostnameId,
    subjects: { user: target.id, topic: topic.id, post: post.id, rss_feed_item: item.id },
    objects: {
      topic: (await createTestTopic({ user })).id,
      post: (await createTestPost({ user })).id,
      topic_alias: await createTestTopicAliasForCategoryMapping({ alias: randomUUID() }),
      url: await insertTestUrl({ hostnameId, url: `https://${hostname}/` }),
    },
  }
}

type Parents = Awaited<ReturnType<typeof createRetentionBallotParents>>

async function ballotTarget(table: VoteBallotTable, parents: Parents) {
  if (table === 'post_votes') return { table, entityId: parents.subjects.post }
  if (table === 'topic_votes') return { table, entityId: parents.subjects.topic }
  if (table === 'user_vouch_votes') return { table, entityId: parents.subjects.user }
  if (table === 'hostname_votes') return { table, entityId: parents.hostnameId }
  if (table === 'rss_feed_item_votes') return { table, entityId: parents.subjects.rss_feed_item }
  if (table === 'agent_moderation_votes')
    return { table, entityId: parents.moderation.newestId, postId: parents.moderation.postId }
  const relation = entityRelationMetadatum.find(
    row => row.election && getEntityRelationVoteTableName(row) === table,
  )
  if (!relation) throw new Error(`Missing election for ${table}`)
  const subjects: Record<string, string> = parents.subjects
  const objects: Record<string, string> = parents.objects
  const subjectId = subjects[relation.subject_type]
  const objectId = objects[relation.object_type]
  if (!subjectId || !objectId) throw new Error(`Missing fixture for ${table}`)
  await insertEntityRelation(relation.table_name, subjectId, objectId)
  const [row] = (await getEntityRelation(relation.table_name, subjectId, objectId)) as {
    id: string
  }[]
  return {
    table: getTestEntityRelationVoteTable(relation.table_name),
    entityId: row!.id,
    subjectId,
  }
}

export async function retentionBallots(
  parents: Parents,
  config: { table: VoteBallotTable; entityColumn: VoteBallotEntityColumn },
) {
  const { table, entityId, subjectId, postId } = await ballotTarget(config.table, parents)
  const { userId } = parents
  return {
    entityId,
    userId,
    async insert(query: TransactionQuery, id: string) {
      const statement = sql`/* insertRetentionBallot */ INSERT INTO `
        .append(table)
        .append(' (id, user_id, score, ')
        .append(config.entityColumn)
      if (subjectId) statement.append(', subject_id')
      if (postId) statement.append(', post_id')
      statement.append(sql`) VALUES (${id}, ${userId}, 1, ${entityId}`)
      if (subjectId) statement.append(sql`, ${subjectId}`)
      if (postId) statement.append(sql`, ${postId}`)
      await query(statement.append(')'))
    },
    async ids(query: TransactionQuery, ids: string[]) {
      const result = await query<{ id: string }>(
        sql`/* readRetentionBallots */ SELECT id FROM `
          .append(table)
          .append(sql` WHERE id = ANY(${ids}::uuid[]) ORDER BY id`),
      )
      return result.rows.map(row => row.id)
    },
  }
}
