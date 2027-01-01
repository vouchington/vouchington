import { describe, expect, it } from 'vitest'
import { createTestTopic, createTestUser, insertTestCard } from '@voucha/test-helpers'
import {
  deleteCardTopicDuringInsertForTest,
  deleteIndividualDuringInsertForTest,
} from '@voucha/test-helpers/postgres-fk-target-race'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { withPostgresQueryFailureForTest } from '@voucha/test-helpers/postgres-query-failure'
import { createIndividualCard, updateIndividualCardById } from './cards.mts'
import { getIndividualCards } from './cards-get.mts'

describe('individual card storage errors', () => {
  it('validates the resulting card dates on full and partial edits without requiring either date', async () => {
    const user = await createTestUser()
    const topic = await createTestTopic({ user, topic_type: 'card' })
    const card = await createIndividualCard(user, user, topic.id)
    const update = (dates: { opened_on?: string | null; closed_on?: string | null }) =>
      updateIndividualCardById(user, user, card.id, dates)
    const invalid = {
      status: 422,
      code: 'CARD_DATE_ORDER_INVALID',
      message: 'The closing date cannot be before the opening date.',
    }
    const day = '2025-03-01'

    await expect(update({ opened_on: day, closed_on: '2024-03-01' })).rejects.toMatchObject(invalid)
    await expect(update({ opened_on: day })).resolves.toMatchObject({
      opened_on: day,
      closed_on: null,
    })
    await expect(update({ closed_on: '2025-02-28' })).rejects.toMatchObject(invalid)
    await expect(update({ closed_on: day })).resolves.toMatchObject({
      opened_on: day,
      closed_on: day,
    })
    await expect(update({ opened_on: '2025-03-02' })).rejects.toMatchObject(invalid)
    await expect(update({ opened_on: null })).resolves.toMatchObject({
      opened_on: null,
      closed_on: day,
    })
  })

  it('accepts active card topics without a card extension row', async () => {
    const user = await createTestUser()
    const topic = await createTestTopic({ user, topic_type: 'card' })

    await expect(createIndividualCard(user, user, topic.id)).resolves.toMatchObject({
      card_topic_id: topic.id,
    })
  })

  it('returns not found when a card topic is deleted during the insert FK check', async () => {
    const user = await createTestUser()
    const topic = await createTestTopic({ user, topic_type: 'card' })
    const outcome = await deleteCardTopicDuringInsertForTest(
      '/* createIndividualCard */',
      topic.id,
      () => createIndividualCard(user, user, topic.id),
    )

    expect(outcome).toMatchObject({ error: { status: 404, message: 'Topic not found' } })
  })

  it('preserves the former validation response when the owner FK fails during insert', async () => {
    const user = await createTestUser()
    const topic = await createTestTopic({ user, topic_type: 'card' })
    const outcome = await deleteIndividualDuringInsertForTest(
      '/* createIndividualCard */',
      user.individual_id!,
      () => createIndividualCard(user, user, topic.id),
    )

    expect(outcome).toMatchObject({
      error: { status: 422, message: 'Invalid card_topic_id' },
    })
  })

  it('preserves the actual generic INSERT error without claiming that a valid card id is invalid', async () => {
    const user = await createTestUser()
    const cardId = await insertTestCard({ createdById: user.id, name: `Card ${user.id}` })
    const failure = await withPostgresQueryFailureForTest('/* createIndividualCard */', () =>
      createIndividualCard(user, user, cardId).catch((err: unknown) => err),
    )

    expect(failure.result).toMatchObject({ code: '25P02' })
    expect(failure.result).toBe(failure.error)
    expect((await getIndividualCards(user, user)).results).toEqual([])
    await expect(createIndividualCard(user, user, cardId)).resolves.toMatchObject({
      card_topic_id: cardId,
    })
    expect((await getIndividualCards(user, user)).results).toHaveLength(1)
  })
})

describe('linking an authorized user card', () => {
  it('checks both cards on the primary', async () => {
    const user = await createTestUser()
    const topic = await createTestTopic({ user, topic_type: 'card' })
    const primaryCard = await createIndividualCard(user, user, topic.id)
    const card = await createIndividualCard(user, user, topic.id)
    await updateIndividualCardById(user, user, card.id, { is_authorized_user: true })

    const { result, pools } = await observeTestPostgresQueryPools(
      '/* assertAuthorizedUserOfCard */',
      () =>
        updateIndividualCardById(user, user, card.id, {
          authorized_user_of_card_id: primaryCard.id,
        }),
    )

    expect(result).toMatchObject({ authorized_user_of_card_id: primaryCard.id })
    expect(pools).toEqual(['write'])
  })
})
