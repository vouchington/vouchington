import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { validateUUID } from '@modules/utils'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { toCardAttributes, type CardAttributesRow } from './cards.mts'
import type { Topic } from './types.mts'

type TopicAttributesRow = {
  card: CardAttributesRow | null
  retailer: boolean
  retailer_countries: { id: number; name: string; code: string }[]
  rewards_program: { company_topic_id: string | null } | null
  rewards_program_status: { lifetime_version_id: string | null; order_index: number } | null
  spending_category: {
    is_foreign_transaction: boolean
    default_spending_frequency: 'monthly' | 'annually'
  } | null
  validation_info: { user_help_text: string; example_urls: string[] } | null
}

// One entry per topic, shared by every viewer. Runtime writers of these rows evict it after commit;
// changes from the config-driven seed appear by TTL. A miss reads the primary so a lagging replica
// cannot refill it.
const getTopicAttributes = caches.topic_attributes.cacheGetByAny(async (topicId: string) => {
  const { rows } = await write<TopicAttributesRow>(sql`/* getTopicAttributes */
    SELECT
      (
        SELECT jsonb_build_object(
          'bank_topic_id', bank_topic_id,
          'brand_topic_id', brand_topic_id,
          'annual_fee_minor_units', annual_fee_minor_units::TEXT,
          'currency_code', currency_code
        )
        FROM card_topics
        WHERE topic_id = ${topicId}
      ) AS card,
      EXISTS (SELECT 1 FROM retailer_topics WHERE topic_id = ${topicId}) AS retailer,
      COALESCE(
        (
          SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'code', c.code) ORDER BY c.name)
          FROM retailer_countries rc
          JOIN countries c ON c.id = rc.country_id
          WHERE rc.retailer_topic_id = ${topicId}
        ),
        '[]'::jsonb
      ) AS retailer_countries,
      (
        SELECT jsonb_build_object('company_topic_id', company_topic_id)
        FROM rewards_program_topics
        WHERE topic_id = ${topicId}
      ) AS rewards_program,
      (
        SELECT jsonb_build_object(
          'lifetime_version_id', lifetime_version_id,
          'order_index', order_index
        )
        FROM rewards_program_status_topics
        WHERE topic_id = ${topicId}
      ) AS rewards_program_status,
      (
        SELECT jsonb_build_object(
          'is_foreign_transaction', is_foreign_transaction,
          'default_spending_frequency', default_spending_frequency
        )
        FROM spending_category_topics
        WHERE topic_id = ${topicId}
      ) AS spending_category,
      (
        SELECT jsonb_build_object(
          'user_help_text', rpv.user_help_text,
          'example_urls', rpvr.example_urls
        )
        FROM referral_program_topic_link_validation_rule_sets trplv
        JOIN referral_program_link_validation_rule_sets rpv
          ON rpv.id = trplv.referral_program_link_validation_rule_set_id
        JOIN referral_program_link_validation_rules rpvr
          ON rpvr.referral_program_link_validation_rule_set_id = rpv.id
        WHERE trplv.referral_program_topic_id = ${topicId}
          AND rpvr.example_urls IS NOT NULL
          AND array_length(rpvr.example_urls, 1) > 0
          AND rpvr.is_referral_link_url = TRUE
          AND rpvr.is_invalid_referral_link_url = FALSE
        ORDER BY rpv.slug ASC, rpvr.id ASC
        LIMIT 1
      ) AS validation_info
  `)
  return rows[0]!
})

export async function getCardAttributesCached(topic: Topic) {
  assert(topic.topic_type === 'card', 400, 'Topic is not a card')
  const { card } = (await getTopicAttributes(topic.id))!
  return card ? toCardAttributes(card) : null
}

export async function getRetailerAttributesCached(topic: Topic) {
  const { retailer } = (await getTopicAttributes(topic.id))!
  return retailer ? {} : null
}

/** The countries of a retailer, or null for a topic without the retailer facet. */
export async function getRetailerCountriesCached(topic: Topic) {
  const { retailer, retailer_countries } = (await getTopicAttributes(topic.id))!
  return retailer ? retailer_countries : null
}

export async function getRewardsProgramAttributesCached(topic: Topic) {
  assert(topic.topic_type === 'rewards_program', 400, 'Topic is not a rewards program')
  return (await getTopicAttributes(topic.id))!.rewards_program
}

export async function getRewardsProgramStatusAttributesCached(topic: Topic) {
  assert(
    topic.topic_type === 'rewards_program_status',
    400,
    'Topic is not a rewards program status',
  )
  return (await getTopicAttributes(topic.id))!.rewards_program_status
}

export async function getSpendingCategoryAttributesCached(topic: Topic) {
  return (await getTopicAttributes(topic.id))!.spending_category
}

export async function getReferralProgramValidationInfoCached(referralProgramId: string) {
  validateUUID(referralProgramId)
  return (await getTopicAttributes(referralProgramId.toLowerCase()))!.validation_info
}
