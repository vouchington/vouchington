import { describe, expect, it } from 'vitest'

import * as clientRoutes from '@/lib/api/client'
import { createIntegrationClientReads } from '@/test-helpers/integration-client-reads'
import { installUserAdminRouteHarness } from '../../test-helpers/user-admin-route-harness.mts'

const integrationClientReads = createIntegrationClientReads(clientRoutes.clientApi)

describe('routes — user and admin', () => {
  const harness = installUserAdminRouteHarness()

  describe('web client API user routes', () => {
    it('getFriendRecommendations resolves', async () => {
      await expect(
        harness.withClientRuntime(
          () => integrationClientReads.getFriendRecommendations<unknown>(),
          harness.userCookieHeader,
        ),
      ).resolves.toMatchObject({
        results: expect.any(Array),
        page_info: { has_next_page: expect.any(Boolean) },
      })
    })

    it('bookmarkEntity creates a bookmark for the topic', async () => {
      const result = await harness.withClientRuntime(
        () => clientRoutes.bookmarkEntity('topic', harness.topicId, 'follow'),
        harness.userCookieHeader,
      )
      expect(result.bookmark).toBeDefined()
    })

    it('unbookmarkEntity resolves after removing the bookmark', async () => {
      await expect(
        harness.withClientRuntime(
          () => clientRoutes.unbookmarkEntity('topic', harness.topicId, 'follow'),
          harness.userCookieHeader,
        ),
      ).resolves.toBeUndefined()
    })
  })
})
