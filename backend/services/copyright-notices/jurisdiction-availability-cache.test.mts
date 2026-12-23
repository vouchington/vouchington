import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { primeValkeyCache } from '@voucha/test-helpers/prime-valkey-cache'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { caches } from '@services/entity-cache/caches'
import {
  getCopyrightJurisdictionAvailabilityCached,
  recordCopyrightJurisdictionPolicyApproval,
  withdrawCopyrightJurisdictionPolicyApproval,
} from './jurisdiction-policy.mts'

/** Statements the next read runs: none while the shared entry is cached. */
async function statementsAfterPriming(write: () => Promise<unknown>) {
  await primeValkeyCache(
    caches.copyright_jurisdiction_availability,
    'all',
    getCopyrightJurisdictionAvailabilityCached,
  )
  expect(await captureScopedTestQueries(getCopyrightJurisdictionAvailabilityCached)).toHaveLength(0)
  await write()
  return (await captureScopedTestQueries(getCopyrightJurisdictionAvailabilityCached)).length
}

describe('copyright jurisdiction availability cache', () => {
  it('is evicted when an approval is recorded or withdrawn', async () => {
    const administrator = await createTestUser({ administrator: true })
    let approvalId = ''

    expect(
      await statementsAfterPriming(async () => {
        const approval = await recordCopyrightJurisdictionPolicyApproval(administrator, {
          jurisdiction: 'uk',
          policyVersion: `uk-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`,
        })
        approvalId = approval.id
      }),
    ).toBe(1)

    expect(
      await statementsAfterPriming(() =>
        withdrawCopyrightJurisdictionPolicyApproval(administrator, approvalId),
      ),
    ).toBe(1)
  })
})
