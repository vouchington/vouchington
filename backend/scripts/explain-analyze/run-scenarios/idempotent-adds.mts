import {
  createHouseholdSpendingCategory,
  createIndividualCard,
  createIndividualRewardsProgramStatus,
} from '../run-services.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

/** Each add runs twice with one key, so the second finds the stored row by its key. */
export async function runIdempotentAddScenarios(cardTopicId: string): Promise<void> {
  const adds = [
    {
      scenario: 'individual-card-create-replay',
      table: 'individual_cards',
      queryName: 'createIndividualCard:replay',
      add: (idempotencyKey: string) =>
        createIndividualCard(seedUser, seedUser, cardTopicId, { idempotencyKey }),
    },
    {
      scenario: 'rewards-program-status-create-replay',
      table: 'individual_rewards_program_statuses',
      queryName: 'createIndividualRewardsProgramStatus:replay',
      add: (idempotencyKey: string) =>
        createIndividualRewardsProgramStatus(seedUser, seedUser, seedUuid(0, '1f'), {
          idempotencyKey,
        }),
    },
    {
      scenario: 'spending-entry-create-replay',
      table: 'spending_entries',
      queryName: 'createHouseholdSpendingCategory:replay',
      add: (idempotencyKey: string) =>
        createHouseholdSpendingCategory(
          seedUser,
          seedUser,
          seedUuid(0, '04'),
          { amount: { amount: 100, currency: 'usd' } },
          undefined,
          { idempotencyKey },
        ),
    },
  ]
  for (const { scenario, table, queryName, add } of adds) {
    registerScenarioContract(scenario, {
      expectations: [
        {
          kind: 'usesIndexes',
          indexes: [`uq_${table}__owner_idempotency_key`],
          queryContains: queryName,
        },
      ],
    })
    const idempotencyKey = crypto.randomUUID()
    await runAndCapture(
      scenario,
      async () => {
        const first = await add(idempotencyKey)
        const second = await add(idempotencyKey)
        if (!first || first.id !== second?.id)
          throw new Error(`${scenario} stored the repeated add twice`)
      },
      undefined,
      queryName,
    )
  }
}
