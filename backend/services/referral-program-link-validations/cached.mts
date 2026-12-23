import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { isUUID, validateUUID } from '@modules/utils'
import { encodeCursor } from '@modules/pagination'
import sql from 'sql-template-strings'
import { listReferralLinkValidations } from './list.mts'
import { getReferralLinkValidationRules, parseRulesPageOptions, toRulesPage } from './rules/get.mts'
import type { ReferralLinkValidationRule } from './rules/types.mts'
import { getReferralLinkValidationBySlug, type ReferralLinkValidation } from './validations.mts'

/** The most rules or rule sets one entry holds; a page reaching past them is read live. */
export const CACHED_REFERRAL_VALIDATION_ROWS = 100

type RuleSetEntry = {
  validation: ReferralLinkValidation
  rules: ReferralLinkValidationRule[]
  has_more_rules: boolean
}

type RuleSetRow = ReferralLinkValidationRule & {
  set_id: string
  set_slug: string
  set_user_help_text: string
  set_updated_at: Date
}

// Every writer of the rule set and its rules evicts the entry after commit, and a miss reads the
// primary so a lagging replica cannot refill it.
const readRuleSet = caches.referral_link_validations.cacheGetByAny(
  async (ruleSetId: string): Promise<RuleSetEntry | null> => {
    const { rows } = await write<RuleSetRow>(sql`/* getReferralLinkValidationEntry */
      SELECT
        rule_set.id AS set_id,
        rule_set.slug AS set_slug,
        rule_set.user_help_text AS set_user_help_text,
        rule_set.updated_at AS set_updated_at,
        rule.*
      FROM referral_program_link_validation_rule_sets rule_set
      LEFT JOIN LATERAL (
        SELECT
          id,
          referral_program_link_validation_rule_set_id AS referral_program_link_validation_id,
          hostname,
          pathname,
          is_referral_link_url,
          is_invalid_referral_link_url,
          user_error_text,
          example_urls,
          created_at,
          updated_at
        FROM referral_program_link_validation_rules
        WHERE referral_program_link_validation_rule_set_id = rule_set.id
        ORDER BY id ASC
        LIMIT ${CACHED_REFERRAL_VALIDATION_ROWS + 1}
      ) rule ON TRUE
      WHERE rule_set.id = ${ruleSetId}
      ORDER BY rule.id ASC
    `)
    const first = rows[0]
    if (!first) return null
    const rules = rows.flatMap(
      ({ set_id: _id, set_slug: _slug, set_user_help_text: _text, set_updated_at: _at, ...rule }) =>
        rule.id ? [rule] : [],
    )
    return {
      validation: {
        id: first.set_id,
        slug: first.set_slug,
        user_help_text: first.set_user_help_text,
        updated_at: first.set_updated_at,
      },
      rules: rules.slice(0, CACHED_REFERRAL_VALIDATION_ROWS),
      has_more_rules: rules.length > CACHED_REFERRAL_VALIDATION_ROWS,
    }
  },
)

const readFirstPage = caches.referral_link_validation_list.cacheGetByAny(async (_key: string) => {
  const page = await listReferralLinkValidations({
    limit: CACHED_REFERRAL_VALIDATION_ROWS,
    readOnly: false,
  })
  return { results: page.results, has_more: page.page_info.has_next_page }
})

/** A slug is not a cache key, so a slug lookup stays live. */
export async function getReferralLinkValidationCached(idOrSlug: string) {
  if (!isUUID(idOrSlug)) return getReferralLinkValidationBySlug(idOrSlug)
  return (await readRuleSet(idOrSlug.toLowerCase()))?.validation ?? null
}

export async function getReferralLinkValidationRulesCached(
  validationId: string,
  options?: { limit?: number; after?: string },
) {
  validateUUID(validationId)
  const { limit, cursorId } = parseRulesPageOptions(options)
  const entry = await readRuleSet(validationId.toLowerCase())
  const after = cursorId?.toLowerCase()
  const rules = (entry?.rules ?? []).filter(rule => !after || rule.id > after)
  if (entry?.has_more_rules && rules.length <= limit)
    return getReferralLinkValidationRules(validationId, options)
  return toRulesPage(rules.slice(0, limit + 1), limit)
}

/** Only the first page without a search is cached: search text and cursors are open-ended keys. */
export async function listReferralLinkValidationsCached(
  options: { limit?: number; after?: string; search?: string } = {},
) {
  const { limit = 50, after, search } = options
  if (after || search || !Number.isInteger(limit) || limit < 1 || limit > 100)
    return listReferralLinkValidations(options)
  const page = (await readFirstPage('all'))!
  const results = page.results.slice(0, limit)
  const hasNextPage = page.results.length > limit || page.has_more
  return {
    results,
    page_info: {
      has_next_page: hasNextPage,
      end_cursor:
        hasNextPage && results.length > 0
          ? encodeCursor({ name: results.at(-1)!.slug, id: results.at(-1)!.id })
          : null,
      start_cursor:
        results.length > 0 ? encodeCursor({ name: results[0]!.slug, id: results[0]!.id }) : null,
    },
  }
}
