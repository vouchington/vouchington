import { runWithCredentialRequestContext } from '@modules/request-client-info'
import * as topicImports from '@services/user-import-export/import-topics'
import { createTestUser } from '@voucha/test-helpers'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { setBookmarkTargets } from './set-bookmark-batch.mts'

describe('setBookmarkTargets', () => {
  it('returns a 409 with the import retry delay when a bookmark recommendation is in progress', async () => {
    const user = await createTestUser()
    const importTopics = vi
      .spyOn(topicImports, 'importTopics')
      .mockRejectedValueOnce(new topicImports.TopicImportInProgressError(17))
    onTestFinished(() => importTopics.mockRestore())

    await expect(
      runWithCredentialRequestContext(
        { interface: 'mcp', credential: 'api_key', client: null, oauthClientId: null },
        () =>
          setBookmarkTargets(
            user,
            {
              kind: 'delegated',
              credentialOwnerId: user.id,
              grantedScopes: ['bookmarks:write', 'posts:write'],
            },
            {
              predicate: 'follow',
              targets: [{ entity_type: 'topic', entity: `New topic ${crypto.randomUUID()}` }],
              recommend_unknown_topics: true,
              idempotency_key: crypto.randomUUID(),
            },
          ),
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONTRIBUTION_ADMISSION_IN_PROGRESS',
      retryAfterSeconds: 17,
    })
  })
})
