import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { getOutstandingMembershipGrantIds } from '@services/memberships/grants/outstanding'
import {
  getActiveMembershipCatalogFromPrimary,
  type MembershipCatalogProduct,
} from '@services/memberships/provider-catalog'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  HEAVY_OUTSTANDING_GRANT_LIVE_COUNT,
  seedHeavyOutstandingMembershipGrantCapacity,
  seedMembershipCatalogReadCapacity,
  seedOutstandingMembershipGrantCapacity,
} from '../seed-data/membership-read-capacity.mts'

export async function runMembershipReadCapacityScenarios(): Promise<void> {
  const grants = await seedOutstandingMembershipGrantCapacity()
  registerScenarioContract('membership-outstanding-grants-at-cap', {
    seededRows: { membership_grants: 103, membership_source_states: 11_114 },
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      { kind: 'maxProcessedRows', relation: 'membership_grants', max: 102 },
      { kind: 'maxProcessedRows', relation: 'membership_source_states', max: 101 },
      { kind: 'maxInputRows', nodeType: 'Sort', max: 100 },
      { kind: 'usesIndexes', indexes: ['idx_membership_grants__user_id'] },
      { kind: 'usesIndexes', indexes: ['membership_source_states_pkey'] },
      { kind: 'noSeqScan', relation: 'membership_grants' },
      { kind: 'noSeqScan', relation: 'membership_source_states' },
    ],
  })
  await runAndCapture(
    'membership-outstanding-grants-at-cap',
    async () => {
      await using query = await beginTransaction()
      assert.deepEqual(await getOutstandingMembershipGrantIds(grants.userId, query), grants.ids)
    },
    undefined,
    'getOutstandingMembershipGrantIds',
    { exactCapturedNames: ['getOutstandingMembershipGrantIds'] },
  )

  const heavyGrants = await seedHeavyOutstandingMembershipGrantCapacity()
  registerScenarioContract('membership-outstanding-grants-heavy-user', {
    seededRows: {
      membership_grants: 103 + HEAVY_OUTSTANDING_GRANT_LIVE_COUNT + 3,
      membership_source_states: 11_114 + HEAVY_OUTSTANDING_GRANT_LIVE_COUNT + 3,
    },
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      // User has 502 grants (>5x LIMIT 100): a Bitmap Heap Scan + Sort would probe all 501
      // non-revoked grants before sorting and fail both row bounds and noSort.
      { kind: 'maxProcessedRows', relation: 'membership_grants', max: 102 },
      { kind: 'maxProcessedRows', relation: 'membership_source_states', max: 101 },
      { kind: 'usesIndexes', indexes: ['idx_membership_grants__user_id'], noSort: true },
      { kind: 'usesIndexes', indexes: ['membership_source_states_pkey'], noSort: true },
      { kind: 'noSeqScan', relation: 'membership_grants' },
      { kind: 'noSeqScan', relation: 'membership_source_states' },
    ],
  })
  await runAndCapture(
    'membership-outstanding-grants-heavy-user',
    async () => {
      await using query = await beginTransaction()
      assert.deepEqual(
        await getOutstandingMembershipGrantIds(heavyGrants.userId, query),
        heavyGrants.ids,
      )
    },
    undefined,
    'getOutstandingMembershipGrantIds',
    { exactCapturedNames: ['getOutstandingMembershipGrantIds'] },
  )

  try {
    await using transaction = await beginTransaction()
    const catalog = await seedMembershipCatalogReadCapacity(transaction)
    registerScenarioContract('membership-active-catalog-near-cap', {
      seededRows: {
        membership_provider_products: 6_124,
        membership_products: 4,
        membership_provider_contexts: 12,
      },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'noSeqScan', relation: 'membership_provider_products' },
        {
          kind: 'usesIndexes',
          indexes: ['idx_membership_provider_products__active_product_context'],
        },
        { kind: 'maxProcessedRows', relation: 'membership_provider_products', max: 784 },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 784 },
      ],
    })
    await runAndCapture(
      'membership-active-catalog-near-cap',
      async () => {
        const products = await getActiveMembershipCatalogFromPrimary({ query: transaction })
        assert.deepEqual(
          sortProviderReferences(
            products.map(product => ({
              ...product,
              providers: product.providers.filter(reference =>
                reference.product_id.startsWith(catalog.prefix),
              ),
            })),
          ),
          sortProviderReferences(catalog.products),
        )
      },
      undefined,
      'getActiveMembershipCatalogFromPrimary',
      { exactCapturedNames: ['getActiveMembershipCatalogFromPrimary'], transaction },
    )
  } finally {
    await write(`/* analyzeAfterMembershipCatalogReadCapacity */ ANALYZE
      membership_products, membership_provider_contexts, membership_provider_products`)
  }
}

function sortProviderReferences(products: MembershipCatalogProduct[]): MembershipCatalogProduct[] {
  return products.map(product => ({
    ...product,
    providers: product.providers.toSorted((left, right) =>
      left.product_id.localeCompare(right.product_id),
    ),
  }))
}
