import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { expectValkeyEviction } from '@voucha/test-helpers/valkey-cache-eviction'
import { caches } from '@services/entity-cache/caches'
import {
  getCopyrightJurisdictionAvailabilityCached,
  recordCopyrightJurisdictionPolicyApproval,
  withdrawCopyrightJurisdictionPolicyApproval,
} from './jurisdiction-policy.mts'

/** Every test file shares this one entry, so it is never primed here. */
const expectAvailabilityEviction = <T,>(write: () => PromiseLike<T>) =>
  expectValkeyEviction(caches.copyright_jurisdiction_availability, 'all', write)

describe('copyright jurisdiction availability cache', () => {
  it('is evicted when an approval is recorded or withdrawn', async () => {
    const administrator = await createTestUser({ administrator: true })

    const approval = await expectAvailabilityEviction(() =>
      recordCopyrightJurisdictionPolicyApproval(administrator, {
        jurisdiction: 'uk',
        policyVersion: `uk-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`,
      }),
    )
    expect(await getCopyrightJurisdictionAvailabilityCached()).toMatchObject({ uk: true })

    // Other files hold approvals of their own, so availability after this is not ours to assert.
    await expectAvailabilityEviction(() =>
      withdrawCopyrightJurisdictionPolicyApproval(administrator, approval.id),
    )
  })
})
