import { write } from '@data-stores/psql'
import onError from '@modules/on-error'
import { invalidate } from '@services/entity-cache/invalidate'
import { getReferralLinkValidationLimit } from '@services/topics/referral-link-validation-limits'
import sql from 'sql-template-strings'

/** Every referral program that uses the rule set, read from the primary in bounded pages. */
export async function listLinkedReferralProgramIds(ruleSetId: string): Promise<string[]> {
  const batchSize = getReferralLinkValidationLimit('rule_cursor_batch_size')
  const programIds: string[] = []
  async function readPage(after: string | null): Promise<void> {
    const query = sql`/* listLinkedReferralProgramIds */
      SELECT referral_program_topic_id
      FROM referral_program_topic_link_validation_rule_sets
      WHERE referral_program_link_validation_rule_set_id = ${ruleSetId}`
    if (after) query.append(sql` AND referral_program_topic_id > ${after}`)
    query.append(sql` ORDER BY referral_program_topic_id ASC LIMIT ${batchSize}`)
    const { rows } = await write<{ referral_program_topic_id: string }>(query)
    programIds.push(...rows.map(row => row.referral_program_topic_id))
    if (rows.length === batchSize) await readPage(rows.at(-1)!.referral_program_topic_id)
  }
  await readPage(null)
  return programIds
}

/**
 * After a committed write to a rule set or its rules: evict the set's entry and the validation
 * info of each program using it. Pass the ids read before a delete, which removes the links.
 */
export async function evictReferralRuleSet(
  ruleSetId: string,
  linkedProgramIds?: string[],
): Promise<void> {
  await invalidate.referral_link_validations(ruleSetId.toLowerCase())
  try {
    const programIds = linkedProgramIds ?? (await listLinkedReferralProgramIds(ruleSetId))
    await invalidate.topic_attributes(...programIds)
  } catch (err) {
    onError(err as Error)
  }
}
