import {
  createMyLandingPage,
  createIndividualCard,
  createDataRequest,
  getOrCreateIndividual,
  reorderProfileLinks,
  upsertUserFinancialProfile,
} from '../run-services.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { beginTransaction, read, write } from '@data-stores/psql'
import { runAndCapture, seedUser } from '../run-support.mts'
import { runLandingPageCandidateScenarios } from './landing-page-candidates.mts'
import { seedLandingPageCreateIndexFixture } from '../seed-data/round-trip-shapes.mts'
import { withRolledBackCapture } from './rollback-capture.mts'
import { runIdempotentAddScenarios } from './idempotent-adds.mts'

export async function runUserProfileRoundTripScenarios(): Promise<void> {
  await runLandingPageCandidateScenarios()
  const { rows: cardTopics } = await read<{ id: string }>(
    `/* explain-card-topic-fixture */
      SELECT id FROM topics WHERE topic_type = 'card' AND deleted_at IS NULL LIMIT 1`,
  )
  if (!cardTopics[0]) throw new Error('The individual-card scenario needs a seeded card topic')
  registerScenarioContract('individual-card-create', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['users_pkey', 'topics_pkey'],
        queryContains: 'WITH valid_topic AS MATERIALIZED',
      },
      // Both modes touch two users, one topic, and one inserted card; budgets add 20%.
      { kind: 'maxProcessedRows', relation: 'users', max: 3 },
      { kind: 'maxProcessedRows', relation: 'topics', max: 2 },
      { kind: 'maxProcessedRows', relation: 'individual_cards', max: 2 },
    ],
  })
  await runAndCapture(
    'individual-card-create',
    () => createIndividualCard(seedUser, seedUser, cardTopics[0]!.id),
    undefined,
    'createIndividualCard',
  )
  await runIdempotentAddScenarios(cardTopics[0].id)

  const representativeIndividual = await getOrCreateIndividual(seedUser)
  registerScenarioContract('individual-representative-read', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['individuals_pkey'],
        queryContains: 'LEFT JOIN individuals',
      },
      // Both modes read one user and one representative row; budgets add 20%.
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'individuals', max: 2 },
    ],
  })
  await runAndCapture(
    'individual-representative-read',
    async () => {
      const measured = await getOrCreateIndividual(seedUser)
      if (measured.id !== representativeIndividual.id)
        throw new Error('Representative individual read must return the seeded user association')
    },
    undefined,
    'getIndividual',
  )

  registerScenarioContract('landing-page-create', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_user_landing_pages__user_id_id'],
        queryContains: 'FROM user_landing_pages',
      },
      // Both modes process one landing-page row; budget adds 20%.
      { kind: 'maxProcessedRows', relation: 'user_landing_pages', max: 2 },
    ],
  })
  const landingPageSlug = `explain-${crypto.randomUUID()}`
  try {
    await using transaction = await beginTransaction()
    await seedLandingPageCreateIndexFixture(transaction)
    await runAndCapture(
      'landing-page-create',
      () =>
        withRolledBackCapture(transaction, () =>
          createMyLandingPage(
            seedUser.id,
            { title: 'Explain landing page', slug: landingPageSlug },
            {
              query: transaction,
            },
          ),
        ),
      undefined,
      'createMyLandingPage',
      { transaction },
    )
  } finally {
    await write('/* analyzeAfterLandingPageCreateIndexFixture */ ANALYZE user_landing_pages')
  }

  registerScenarioContract('data-request-create', {
    // Both modes insert one data-request row; budget adds 20%.
    expectations: [{ kind: 'maxProcessedRows', relation: 'user_data_requests', max: 2 }],
  })
  {
    await using transaction = await beginTransaction()
    await runAndCapture(
      'data-request-create',
      () =>
        withRolledBackCapture(transaction, async () => {
          const request = await createDataRequest(seedUser.id, seedUser.id, { query: transaction })
          if (!request.id) throw new Error('Data-request scenario did not return its created row')
        }),
      undefined,
      'createDataRequest',
      { transaction },
    )
  }

  registerScenarioContract('financial-profile-upsert', {
    // Both modes touch one owner, individual, and financial-profile row per statement; +20%.
    expectations: [
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'individuals', max: 2 },
      { kind: 'maxProcessedRows', relation: 'individual_financial_profiles', max: 2 },
    ],
  })
  await runAndCapture(
    'financial-profile-upsert',
    () => upsertUserFinancialProfile(seedUser.id, { hard_inquiries_12m: 4 }),
    undefined,
    ['upsertUserFinancialProfile:getOwner', 'upsertUserFinancialProfile'],
  )

  const { rows: profileLinks } = await read<{ id: string }>(
    `/* explain-profile-link-reorder-fixture */
      SELECT id FROM user_profile_links WHERE user_id = $1 ORDER BY id`,
    [seedUser.id],
  )
  if (profileLinks.length === 0)
    throw new Error('The profile-link reorder scenario needs seeded links for seedUser')
  registerScenarioContract('profile-link-reorder', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_user_profile_links__user_id_sort'],
        queryContains: 'WITH existing AS MATERIALIZED',
      },
      // Both modes process nine profile-link rows across validation and update; budget is +20%.
      { kind: 'maxProcessedRows', relation: 'user_profile_links', max: 11 },
    ],
  })
  await runAndCapture(
    'profile-link-reorder',
    () =>
      reorderProfileLinks(
        seedUser.id,
        profileLinks.map(row => row.id),
      ),
    undefined,
    'reorderProfileLinks',
  )
}
