import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'

const compareUuid = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

export async function seedTopicMergePreflightValuations(input: {
  sourceTopicId: string
  destinationTopicId: string
  count: number
  destinationConflictIndex?: number
}) {
  await write(
    `/* seedTopicMergePreflightValuations subtypes */
      INSERT INTO rewards_program_topics (topic_id)
      VALUES ($1::uuid), ($2::uuid) ON CONFLICT (topic_id) DO NOTHING`,
    [input.sourceTopicId, input.destinationTopicId],
  )
  const { rows: indRows } = await write<{ id: string }>(
    `/* seedTopicMergePreflightValuations individuals */
      INSERT INTO individuals (id) SELECT uuidv7() FROM generate_series(1, $1::int) RETURNING id`,
    [input.count],
  )
  const ordered = indRows.map(row => row.id).toSorted(compareUuid)
  await write(
    `/* seedTopicMergePreflightValuations source */
      INSERT INTO individual_rewards_program_point_valuations (
        individual_id, rewards_program_topic_id, value_microunits_per_point, currency_code
      )
      SELECT id, $1::uuid, 10000, 'usd' FROM unnest($2::uuid[]) AS input(id)`,
    [input.sourceTopicId, ordered.toReversed()],
  )
  if (input.destinationConflictIndex !== undefined) {
    await write(
      `/* seedTopicMergePreflightValuations destination */
        INSERT INTO individual_rewards_program_point_valuations (
          individual_id, rewards_program_topic_id, value_microunits_per_point, currency_code
        ) VALUES ($1::uuid, $2::uuid, 10000, 'usd')`,
      [ordered[input.destinationConflictIndex]!, input.destinationTopicId],
    )
  }
  return {
    orderedIds: ordered,
    cleanup: async () => {
      await write(
        `/* cleanupTopicMergePreflightValuations */ DELETE FROM individuals WHERE id = ANY($1::uuid[])`,
        [ordered],
      )
    },
  }
}

export async function seedTopicMergePreflightRetailerCountries(input: {
  sourceTopicId: string
  destinationTopicId: string
  count: number
  destinationConflictIndex?: number
}) {
  await write(
    `/* seedTopicMergePreflightRetailerCountries subtypes */
      INSERT INTO retailer_topics (topic_id)
      VALUES ($1::uuid), ($2::uuid) ON CONFLICT (topic_id) DO NOTHING`,
    [input.sourceTopicId, input.destinationTopicId],
  )
  const { rows: countries } = await write<{ id: number }>(
    `/* seedTopicMergePreflightRetailerCountries pick */
      SELECT id FROM countries ORDER BY id LIMIT $1::int`,
    [input.count],
  )
  const ordered = countries.map(row => row.id)
  await write(
    `/* seedTopicMergePreflightRetailerCountries source */
      INSERT INTO retailer_countries (retailer_topic_id, country_id)
      SELECT $1::uuid, id FROM unnest($2::smallint[]) AS input(id)`,
    [input.sourceTopicId, ordered.toReversed()],
  )
  if (input.destinationConflictIndex !== undefined) {
    await write(
      `/* seedTopicMergePreflightRetailerCountries destination */
        INSERT INTO retailer_countries (retailer_topic_id, country_id) VALUES ($1::uuid, $2::smallint)`,
      [input.destinationTopicId, ordered[input.destinationConflictIndex]!],
    )
  }
  return {
    orderedIds: ordered,
    cleanup: async () => {
      await write(
        `/* cleanupTopicMergePreflightRetailerCountries */
          DELETE FROM retailer_countries WHERE retailer_topic_id = ANY($1::uuid[])`,
        [[input.sourceTopicId, input.destinationTopicId]],
      )
    },
  }
}

export async function seedTopicMergePreflightRuleSets(input: {
  sourceTopicId: string
  destinationTopicId: string
  count: number
  destinationConflictIndex?: number
}) {
  const slugPrefix = `test_preflight_${randomUUID().replaceAll('-', '_')}`
  await write(
    `/* seedTopicMergePreflightRuleSets subtypes */
      INSERT INTO referral_program_topics (topic_id)
      VALUES ($1::uuid), ($2::uuid) ON CONFLICT (topic_id) DO NOTHING`,
    [input.sourceTopicId, input.destinationTopicId],
  )
  const { rows: ruleSets } = await write<{ id: string }>(
    `/* seedTopicMergePreflightRuleSets insert */
      INSERT INTO referral_program_link_validation_rule_sets (slug, user_help_text)
      SELECT $1 || '_' || entry.n, '' FROM generate_series(1, $2::int) AS entry(n) RETURNING id`,
    [slugPrefix, input.count],
  )
  const ordered = ruleSets.map(row => row.id).toSorted(compareUuid)
  await write(
    `/* seedTopicMergePreflightRuleSets source */
      INSERT INTO referral_program_topic_link_validation_rule_sets (
        referral_program_topic_id, referral_program_link_validation_rule_set_id
      ) SELECT $1::uuid, id FROM unnest($2::uuid[]) AS input(id)`,
    [input.sourceTopicId, ordered.toReversed()],
  )
  if (input.destinationConflictIndex !== undefined) {
    await write(
      `/* seedTopicMergePreflightRuleSets destination */
        INSERT INTO referral_program_topic_link_validation_rule_sets (
          referral_program_topic_id, referral_program_link_validation_rule_set_id
        ) VALUES ($1::uuid, $2::uuid)`,
      [input.destinationTopicId, ordered[input.destinationConflictIndex]!],
    )
  }
  return {
    orderedIds: ordered,
    cleanup: async () => {
      await write(
        `/* cleanupTopicMergePreflightRuleSets */
          DELETE FROM referral_program_link_validation_rule_sets WHERE id = ANY($1::uuid[])`,
        [ordered],
      )
    },
  }
}
