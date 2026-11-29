import { write } from '@data-stores/psql'

const compareUuid = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

// Seed enough source links (1,000) alongside 50x100 background links so page 1 and page 2
// stay well above LIMIT 64 in planner estimates even on CI's 30k-row referral links table.
export const REFERRAL_LINK_SOURCE_COUNT = 1_000
export const REFERRAL_LINK_FIRST_PAGE_TOMBSTONES = 10
const REFERRAL_LINK_BG_PER_PROGRAM = 100

export async function seedTopicMergePreflightReferenceData(input: {
  actorId: string
  cohort: string
  limit: number
  urlIds: readonly string[]
  countryIds: readonly number[]
  refSource: string
  refDestination: string
  refBackground: readonly string[]
  rewSource: string
  rewDestination: string
  rewBackground: readonly string[]
  retSource: string
  retDestination: string
  retBackground: readonly string[]
  individualIds: string[]
  ruleSetIds: string[]
}) {
  const { rows: srcLinks } = await write<{ id: string; url_id: string }>(
    `/* seedExplainTopicMergePreflightLinks */
      INSERT INTO user_referral_program_links (user_id, referral_program_topic_id, url_id, created_via, deleted_at)
      SELECT $1::uuid, $2::uuid, u.id, 'system', CASE WHEN u.ordinal <= $4::int THEN CURRENT_TIMESTAMP END
      FROM unnest($3::uuid[]) WITH ORDINALITY AS u(id, ordinal) RETURNING id, url_id`,
    [input.actorId, input.refSource, input.urlIds, REFERRAL_LINK_FIRST_PAGE_TOMBSTONES],
  )
  const orderedLinks = srcLinks.toSorted((left, right) => compareUuid(left.id, right.id))
  await write(
    `/* seedExplainTopicMergePreflightLinkConflict */
      INSERT INTO user_referral_program_links (user_id, referral_program_topic_id, url_id, created_via)
      VALUES ($1::uuid, $2::uuid, $3::uuid, 'system')`,
    [input.actorId, input.refDestination, orderedLinks[input.limit * 2 - 1]!.url_id],
  )
  await write(
    `/* seedExplainTopicMergePreflightBgLinks */
      INSERT INTO user_referral_program_links (user_id, referral_program_topic_id, url_id, created_via)
      SELECT $1::uuid, t.id, u.id, 'system' FROM unnest($2::uuid[]) AS t(id) CROSS JOIN unnest($3::uuid[]) AS u(id)`,
    [input.actorId, input.refBackground, input.urlIds.slice(0, REFERRAL_LINK_BG_PER_PROGRAM)],
  )

  const { rows: indRows } = await write<{ id: string }>(
    `/* seedExplainTopicMergePreflightIndividuals */ INSERT INTO individuals (id) SELECT uuidv7() FROM generate_series(1, $1::int) RETURNING id`,
    [input.limit + 20],
  )
  input.individualIds.push(...indRows.map(row => row.id).toSorted(compareUuid))
  const srcIndividuals = input.individualIds.slice(0, input.limit + 1)
  await write(
    `/* seedExplainTopicMergePreflightValuations */
      INSERT INTO individual_rewards_program_point_valuations (individual_id, rewards_program_topic_id, value_microunits_per_point, currency_code)
      SELECT i.id, $1::uuid, 10000, 'usd'::currency_codes FROM unnest($3::uuid[]) AS i(id)
      UNION ALL SELECT $4::uuid, $2::uuid, 10000, 'usd'::currency_codes
      UNION ALL SELECT i.id, t.id, 10000, 'usd'::currency_codes FROM unnest($5::uuid[]) AS t(id) CROSS JOIN unnest($6::uuid[]) AS i(id)`,
    [
      input.rewSource,
      input.rewDestination,
      srcIndividuals,
      srcIndividuals.at(-1)!,
      input.rewBackground,
      input.individualIds,
    ],
  )

  const srcCountries = input.countryIds.slice(0, input.limit + 1)
  await write(
    `/* seedExplainTopicMergePreflightRetailerCountries */
      INSERT INTO retailer_countries (retailer_topic_id, country_id)
      SELECT $1::uuid, c.id FROM unnest($3::smallint[]) AS c(id)
      UNION ALL SELECT $2::uuid, $4::smallint
      UNION ALL SELECT t.id, c.id FROM unnest($5::uuid[]) AS t(id) CROSS JOIN unnest($6::smallint[]) AS c(id)`,
    [
      input.retSource,
      input.retDestination,
      srcCountries,
      srcCountries.at(-1)!,
      input.retBackground,
      input.countryIds,
    ],
  )

  const { rows: rsRows } = await write<{ id: string }>(
    `/* seedExplainTopicMergePreflightRuleSets */
      INSERT INTO referral_program_link_validation_rule_sets (slug, user_help_text)
      SELECT 'explain_preflight_' || replace($1, '-', '_') || '_' || entry.n, ''
      FROM generate_series(1, $2::int) AS entry(n) RETURNING id`,
    [input.cohort.slice(-12), input.limit + 20],
  )
  input.ruleSetIds.push(...rsRows.map(row => row.id).toSorted(compareUuid))
  const srcRuleSets = input.ruleSetIds.slice(0, input.limit + 1)
  await write(
    `/* seedExplainTopicMergePreflightRuleSetBindings */
      INSERT INTO referral_program_topic_link_validation_rule_sets (referral_program_topic_id, referral_program_link_validation_rule_set_id)
      SELECT $1::uuid, r.id FROM unnest($3::uuid[]) AS r(id)
      UNION ALL SELECT $2::uuid, $4::uuid
      UNION ALL SELECT t.id, r.id FROM unnest($5::uuid[]) AS t(id) CROSS JOIN unnest($6::uuid[]) AS r(id)`,
    [
      input.refSource,
      input.refDestination,
      srcRuleSets,
      srcRuleSets.at(-1)!,
      input.refBackground.slice(0, 20),
      input.ruleSetIds,
    ],
  )

  return {
    orderedLinkIds: orderedLinks.map(row => row.id),
    srcIndividuals,
    srcCountries,
    srcRuleSets,
  }
}

export async function seedTopicMergePriorityFixture(input: {
  actorId: string
  limit: number
  prioSource: string
  prioDestination: string
  prioRest: readonly string[]
}) {
  const prioSourceObjects = input.prioRest.slice(0, input.limit + 1)
  const prioDestinationObjects = input.prioRest.slice(0, 5)
  await write(
    `/* seedExplainTopicMergePriorityEdges */
      INSERT INTO relation__topic__category__topic (subject_id, object_id)
      SELECT $1::uuid, o.id FROM unnest($3::uuid[]) AS o(id)
      UNION ALL SELECT $2::uuid, o.id FROM unnest($4::uuid[]) AS o(id)
      UNION ALL SELECT s.id, o.id FROM unnest($5::uuid[]) AS s(id) CROSS JOIN unnest($6::uuid[]) AS o(id) WHERE s.id <> o.id`,
    [
      input.prioSource,
      input.prioDestination,
      prioSourceObjects,
      prioDestinationObjects,
      input.prioRest.slice(input.limit + 1, input.limit + 51),
      input.prioRest.slice(0, 40),
    ],
  )
  const {
    rows: [operation],
  } = await write<{ id: string }>(
    `/* seedExplainTopicMergePriorityOperation */
      INSERT INTO topic_merge_operations (source_topic_id, destination_topic_id, requested_by_id)
      VALUES ($1::uuid, $2::uuid, $3::uuid) RETURNING id`,
    [input.prioSource, input.prioDestination, input.actorId],
  )
  return { operationId: operation!.id, prioSourceObjects, prioDestinationObjects }
}
