import { read, withTransactionOptions } from '@data-stores/psql'
import { assertReferralLinkValidationRuleCapacity } from '@services/topics/referral-link-validation-limits'
import sql from 'sql-template-strings'
import { evictReferralRuleSet } from '../evict.mts'
import type { ReferralLinkValidationRule } from './types.mts'

export async function upsertReferralLinkValidationRule(
  validationId: string,
  data: {
    hostname: string
    pathname: string
    example_urls?: string[] | null
  },
): Promise<ReferralLinkValidationRule> {
  const hostname = data.hostname.toLowerCase().trim()
  const pathname = data.pathname.trim()

  const { rows: existing } = await read<ReferralLinkValidationRule>(
    sql`/* upsertReferralLinkValidationRule:get */
      SELECT
        id,
        referral_program_link_validation_rule_set_id,
        hostname,
        pathname,
        is_referral_link_url,
        is_invalid_referral_link_url,
        user_error_text,
        example_urls,
        created_at,
        updated_at
      FROM referral_program_link_validation_rules
      WHERE referral_program_link_validation_rule_set_id = ${validationId}
        AND hostname = ${hostname}
        AND pathname = ${pathname}
      LIMIT 1
    `,
  )

  if (existing[0]) return existing[0]

  const exampleUrls = data.example_urls ?? null

  const rule = await withTransactionOptions({}, async query => {
    await assertReferralLinkValidationRuleCapacity(validationId, query)
    const { rows } =
      await query<ReferralLinkValidationRule>(sql`/* upsertReferralLinkValidationRule:insert */
      INSERT INTO referral_program_link_validation_rules (
        referral_program_link_validation_rule_set_id,
        hostname,
        pathname,
        example_urls
      )
      VALUES (
        ${validationId},
        ${hostname},
        ${pathname},
        ${exampleUrls}
      )
      RETURNING
        id,
        referral_program_link_validation_rule_set_id,
        hostname,
        pathname,
        is_referral_link_url,
        is_invalid_referral_link_url,
        user_error_text,
        example_urls,
        created_at,
        updated_at
    `)
    return rows[0]
  })
  await evictReferralRuleSet(validationId)
  return rule
}
