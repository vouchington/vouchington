import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestUser, insertTestTopic } from '@voucha/test-helpers'
import { insertTestCard } from '@voucha/test-helpers/entities/cards'
import { getTestCountryId, insertTestRetailer } from '@voucha/test-helpers/entities/retailers'
import { mergeTopicsForTest } from '@voucha/test-helpers/merge-topics'
import { primeValkeyCache } from '@voucha/test-helpers/prime-valkey-cache'
import { caches } from '@services/entity-cache/caches'
import type { PrivateUser } from '@services/users/types'
import {
  getCardAttributesCached,
  getRetailerAttributesCached,
  getRetailerCountriesCached,
  getRewardsProgramAttributesCached,
  getSpendingCategoryAttributesCached,
} from './attributes-cached.mts'
import { updateCardAttributes } from './cards.mts'
import { getTopicByAny } from './get.mts'
import { processTopicMergeReferencePage } from './merge-reference-pages.mts'
import { topicMergeSubtypePosition } from '@voucha/test-helpers/topic-merge-subtype-positions'
import type { TopicMergeOperationRow } from './merge-operation-types.mts'
import { processTopicMergeReferenceStagePage } from './merge-stage-reference.mts'
import { updateRetailerCountries } from './retailers.mts'
import { replaceSpendingCategoryAttributes } from './spending-categories.mts'
import type { Topic } from './types.mts'
import { updateTopic } from './update.mts'

let administrator: PrivateUser | undefined
async function admin() {
  administrator ??= await createTestUser({ administrator: true })
  return administrator
}

async function seedTopic(topicType: Topic['topic_type'] = 'topic') {
  const slug = `attributes-${crypto.randomUUID()}`
  const createdById = (await admin()).id
  const id = await insertTestTopic({ name: slug, slug, createdById, topicType })
  return (await getTopicByAny(id, { readOnly: false }))!
}

async function seedCard() {
  const id = await insertTestCard({ createdById: (await admin()).id })
  return (await getTopicByAny(id, { readOnly: false }))!
}

/** Reads the shared entry, leaving it cached so the next write has something to evict. */
async function primed<T>(topicId: string, read: () => Promise<T>): Promise<T> {
  await primeValkeyCache(caches.topic_attributes, topicId, read)
  return read()
}

/** Runs the one merge step that writes a subtype table, in its own committed transaction. */
async function runSubtypeStage(
  stage: 'subtype_create' | 'subtype_delete',
  table: Parameters<typeof topicMergeSubtypePosition>[0],
  sourceId: string,
  destinationId: string,
) {
  const operation = {
    id: crypto.randomUUID(),
    stage,
    stage_table_position: topicMergeSubtypePosition(table),
    source_topic_id: sourceId,
    destination_topic_id: destinationId,
  } as TopicMergeOperationRow
  await using query = await beginTransaction()
  await processTopicMergeReferenceStagePage(query, operation, 10)
  await query.commit()
}

describe('topic attributes cache', () => {
  it('follows an attribute upsert', async () => {
    const card = await seedCard()
    const bank = await seedTopic()
    const read = () => getCardAttributesCached(card)
    expect(await primed(card.id, read)).toMatchObject({ bank_topic_id: null })

    await updateCardAttributes(await admin(), card, { bank_topic_id: bank.id })

    expect(await primed(card.id, read)).toMatchObject({ bank_topic_id: bank.id })
  })

  it('follows a retailer country replacement', async () => {
    const topic = await seedTopic()
    await insertTestRetailer({ topicId: topic.id })
    const read = () => getRetailerCountriesCached(topic)
    expect(await primed(topic.id, read)).toEqual([])
    const country = await getTestCountryId('US')

    await updateRetailerCountries(await admin(), topic, [country])

    expect(await primed(topic.id, read)).toEqual([expect.objectContaining({ id: country })])
  })

  it('follows a spending category replacement', async () => {
    const topic = await seedTopic()
    const read = () => getSpendingCategoryAttributesCached(topic)
    expect(await primed(topic.id, read)).toBeNull()

    await replaceSpendingCategoryAttributes(await admin(), topic, { is_foreign_transaction: true })

    expect(await primed(topic.id, read)).toEqual({
      is_foreign_transaction: true,
      default_spending_frequency: 'monthly',
    })
  })

  it('follows the row a topic type change creates', async () => {
    const topic = await seedTopic()
    const program: Topic = { ...topic, topic_type: 'rewards_program' }
    const read = () => getRewardsProgramAttributesCached(program)
    expect(await primed(topic.id, read)).toBeNull()

    await updateTopic(await admin(), topic, { topic_type: 'rewards_program' })

    expect(await primed(topic.id, read)).toEqual({ company_topic_id: null })
  })

  it('follows a merge copying a subtype to its destination', async () => {
    const [source, destination] = [await seedCard(), await seedTopic('card')]
    const read = () => getCardAttributesCached(destination)
    expect(await primed(destination.id, read)).toBeNull()

    await runSubtypeStage('subtype_create', 'card_topics', source.id, destination.id)

    expect(await primed(destination.id, read)).toMatchObject({ bank_topic_id: null })
  })

  it('follows a merge deleting the source subtype', async () => {
    const [source, destination] = [await seedTopic(), await seedTopic()]
    await insertTestRetailer({ topicId: source.id })
    const read = () => getRetailerAttributesCached(source)
    expect(await primed(source.id, read)).toEqual({})

    await runSubtypeStage('subtype_delete', 'retailer_topics', source.id, destination.id)

    expect(await primed(source.id, read)).toBeNull()
  })

  it("follows a merge repointing another topic's reference", async () => {
    const [card, source, destination] = [await seedCard(), await seedTopic(), await seedTopic()]
    await updateCardAttributes(await admin(), card, { bank_topic_id: source.id })
    const read = () => getCardAttributesCached(card)
    expect(await primed(card.id, read)).toMatchObject({ bank_topic_id: source.id })

    await using query = await beginTransaction()
    const reference = { table: 'card_topics' as const, columns: ['bank_topic_id'] }
    await processTopicMergeReferencePage(
      query,
      crypto.randomUUID(),
      reference,
      source.id,
      destination.id,
      10,
    )
    await query.commit()

    expect(await primed(card.id, read)).toMatchObject({ bank_topic_id: destination.id })
  })

  it('follows a whole topic merge', async () => {
    const [card, source, destination] = [await seedCard(), await seedTopic(), await seedTopic()]
    await updateCardAttributes(await admin(), card, { bank_topic_id: source.id })
    const read = () => getCardAttributesCached(card)
    expect(await primed(card.id, read)).toMatchObject({ bank_topic_id: source.id })

    await mergeTopicsForTest(await admin(), source, destination)

    expect(await primed(card.id, read)).toMatchObject({ bank_topic_id: destination.id })
  })
})
