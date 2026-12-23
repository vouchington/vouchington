import {
  read,
  registerPostCommitAction,
  withTransactionOptions,
  type QueryOptions,
} from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { validateUUID } from '@modules/utils'
import type { PrivateUser } from '@services/users/types'
import type { Topic } from './types.mts'
import {
  assertReferralProgramAndLinkValidationExist,
  assertTopicExists,
  validateOptionalTimestamp,
} from './validation.mts'
import { currentUserCanUpdateTopic } from './authorization.mts'
import { assertReferralProgramRuleSetCapacity } from './referral-link-validation-limits.mts'
import { upsertTopicAttributes, type TopicAttributeRowMap } from './upsert-attributes.mts'

type ReferralProgramAttributes = {
  company_topic_id?: string | null
  enabled_at?: string | null
  disabled_at?: string | null
}

export async function getReferralProgramAttributes(
  topic: Topic,
): Promise<ReferralProgramAttributes | null> {
  assert(topic.topic_type === 'referral_program', 400, 'Topic is not a referral program')

  const { rows } = await read(sql`/* getReferralProgramAttributes */
    SELECT
      rp.company_topic_id,
      rp.enabled_at,
      rp.disabled_at
    FROM referral_program_topics rp
    WHERE rp.topic_id = ${topic.id}
    LIMIT 1
  `)
  return rows[0] ?? null
}

export async function enableReferralProgram(
  topicId: string,
  companyId?: string | null,
): Promise<void> {
  const columns = ['enabled_at']
  const values: unknown[] = [new Date().toISOString()]
  if (companyId !== undefined) {
    columns.push('company_topic_id')
    values.push(companyId ?? null)
  }
  await upsertTopicAttributes('referral_program_topics', topicId, columns, values)
}

export async function linkValidationToReferralProgram(
  currentUser: PrivateUser | null,
  referralProgramId: string,
  validationId: string,
  options?: QueryOptions,
): Promise<void> {
  assert(currentUser, 401, 'Unauthorized')
  assert(currentUserCanUpdateTopic(currentUser), 403, 'Forbidden')
  await assertReferralProgramAndLinkValidationExist(referralProgramId, validationId, options)
  await withTransactionOptions(options ?? {}, async query => {
    await assertReferralProgramRuleSetCapacity(referralProgramId, validationId, query)
    await query(sql`/* linkValidationToReferralProgram */
        INSERT INTO referral_program_topic_link_validation_rule_sets (referral_program_topic_id, referral_program_link_validation_rule_set_id)
        VALUES (${referralProgramId}, ${validationId})
        ON CONFLICT DO NOTHING
      `)
  })
  const evict = () => invalidate.topic_attributes(referralProgramId)
  if (options?.query) registerPostCommitAction(options.query, evict)
  else await evict()
}

export async function unlinkValidationFromReferralProgram(
  currentUser: PrivateUser | null,
  referralProgramId: string,
  validationId: string,
): Promise<void> {
  assert(currentUser, 401, 'Unauthorized')
  assert(currentUserCanUpdateTopic(currentUser), 403, 'Forbidden')
  validateUUID(referralProgramId)
  validateUUID(validationId)

  await withTransactionOptions({}, query =>
    query(sql`/* unlinkValidationFromReferralProgram */
        DELETE FROM referral_program_topic_link_validation_rule_sets
        WHERE referral_program_topic_id = ${referralProgramId}
          AND referral_program_link_validation_rule_set_id = ${validationId}
      `),
  )
  await invalidate.topic_attributes(referralProgramId)
}

export async function updateReferralProgramAttributes(
  currentUser: PrivateUser | null,
  topic: Topic,
  attributes: ReferralProgramAttributes,
): Promise<TopicAttributeRowMap['referral_program_topics'] | null> {
  assert(currentUser, 401, 'User not logged in')
  assert(currentUserCanUpdateTopic(currentUser), 403, 'Forbidden')
  assert(topic.topic_type === 'referral_program', 400, 'Topic is not a referral program')

  const columns: string[] = []
  const values: unknown[] = []

  if (
    attributes.enabled_at !== undefined &&
    attributes.disabled_at !== undefined &&
    attributes.enabled_at !== null &&
    attributes.disabled_at !== null
  ) {
    assert(false, 422, 'enabled_at and disabled_at cannot both be set')
  }

  if ('company_topic_id' in attributes) {
    if (attributes.company_topic_id != null)
      await assertTopicExists(attributes.company_topic_id, 'company_topic_id')
    columns.push('company_topic_id')
    values.push(attributes.company_topic_id ?? null)
  }
  if ('enabled_at' in attributes) {
    validateOptionalTimestamp(attributes.enabled_at, 'enabled_at')
    columns.push('enabled_at')
    values.push(attributes.enabled_at ?? null)
  }
  if ('disabled_at' in attributes) {
    validateOptionalTimestamp(attributes.disabled_at, 'disabled_at')
    columns.push('disabled_at')
    values.push(attributes.disabled_at ?? null)
  }

  return upsertTopicAttributes('referral_program_topics', topic.id, columns, values)
}
