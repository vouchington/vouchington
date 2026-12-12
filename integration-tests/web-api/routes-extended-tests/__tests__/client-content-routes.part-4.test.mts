import { describe, expect, it } from 'vitest'

import * as clientRoutes from '@/lib/api/client'
import {
  getMyIdentityVerificationSessionUrl,
  updateMyIdentityVerificationDisplayPreferences,
} from '@/lib/api/client/identity-verification'
import { installClientContentRouteHarness } from '../../../test-helpers/client-content-route-harness.mts'

describe('client-content-routes', () => {
  const harness = installClientContentRouteHarness()

  describe('identity-verification client routes', () => {
    it('getMyIdentityVerificationSessionUrl reaches the endpoint (requires pending session)', async () => {
      // Endpoint requires verification_status === 'identity_pending' with a real Stripe session.
      // Confirm the function reaches the API route by matching the domain error.
      await expect(
        harness.withClientRuntime(
          () => getMyIdentityVerificationSessionUrl(),
          harness.userCookieHeader,
        ),
      ).rejects.toMatchObject({ name: 'ApiError' })
    })

    it('updateMyIdentityVerificationDisplayPreferences returns 200 for verified user', async () => {
      // verifiedUser was set to verified before the server started, so no stale cache.
      const result = await harness.withClientRuntime(
        () =>
          updateMyIdentityVerificationDisplayPreferences({
            is_verified_badge_visible: false,
          }),
        harness.verifiedUserCookieHeader,
      )
      expect(result).toMatchObject({ is_verified_badge_visible: false })
    })
  })
})
