import { invalidateTestTopics } from './topics/invalidate.mts'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { insertTestTopic } from './topics.mts'
import { createRandomString } from '../data.mts'

/**
 * Assign a referral program topic to a card topic via topics.referral_program_id.
 * The referralProgramId must be a topic of type 'referral_program'.
 */
export async function assignReferralProgramToCard(
  cardTopicId: string,
  referralProgramId: string,
): Promise<void> {
  await write(
    sql`/* assignReferralProgramToCard */
    UPDATE topics
    SET referral_program_topic_id = ${referralProgramId}
    WHERE id = ${cardTopicId}
  `,
  )
  await invalidateTestTopics(cardTopicId)
}

/**
 * Insert a test card topic
 */
export async function insertTestCard(data: {
  name?: string
  createdById: string
}): Promise<string> {
  const slug = `card-${createRandomString(10)}`
  const name = data.name || `Test Card ${createRandomString(8)}`
  const topicId = await insertTestTopic({
    name,
    slug,
    createdById: data.createdById,
    topicType: 'card',
  })

  await write(
    sql`/* insertTestCard */
    INSERT INTO card_topics (topic_id)
    VALUES (${topicId})
  `,
  )

  return topicId
}

/**
 * Insert a test referral program topic
 */
export async function insertTestReferralProgram(data: {
  createdById: string
  name?: string
}): Promise<string> {
  const suffix = createRandomString(10)
  const name = data.name || `Referral Program ${suffix}`
  const topicId = await insertTestTopic({
    name,
    slug: `rp-${suffix}`,
    createdById: data.createdById,
    topicType: 'referral_program',
  })

  // Insert into referral_program_topics table to satisfy FK constraint
  await write(
    sql`/* insertTestReferralProgram */
    INSERT INTO referral_program_topics (topic_id, enabled_at)
    VALUES (${topicId}, CURRENT_TIMESTAMP)
    ON CONFLICT (topic_id) DO NOTHING
  `,
  )

  return topicId
}
