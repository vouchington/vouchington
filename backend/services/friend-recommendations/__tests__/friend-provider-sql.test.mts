import { describe, expect, it } from 'vitest'
import { FRIEND_SYNC_PROVIDERS } from '@voucha/config/friend-sync'
import { beginTransaction } from '@voucha/test-helpers'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { getFriendAccountSweepUpperId, getFriendSyncProviderUserId } from '../accounts-to-sync.mts'
import { resolveConnectedFriendReferences } from '../../oauth-accounts/resolve-friend-reference-page.mts'
import { getOAuthFriendReferenceConnectBatchSize } from '../../oauth-accounts/work-limits.mts'

describe('friend provider SQL', () => {
  it.each(FRIEND_SYNC_PROVIDERS)(
    'routes account reads and friend resolution to %s',
    async provider => {
      await using query = await beginTransaction()
      const id = crypto.randomUUID()
      const statements = await captureScopedTestQueries(async () => {
        await getFriendAccountSweepUpperId(provider)
        await getFriendSyncProviderUserId(provider, id)
        await resolveConnectedFriendReferences(query, provider, id)
      })
      const accounts = `${provider}_accounts`
      const friends = `${provider}_friends`
      expect(
        statements.map(({ text, values }) => [
          [...text.matchAll(/\b(?:FROM|UPDATE)\s+(\w+_(?:accounts|friends))\b/gi)].map(
            match => match[1],
          ),
          values,
        ]),
      ).toEqual([
        [[accounts], []],
        [[accounts], [id]],
        [
          [accounts, friends, friends],
          [id, getOAuthFriendReferenceConnectBatchSize()],
        ],
        [[accounts, friends], [id]],
        [[accounts], [id]],
      ])
      expect(statements[1].text).toContain(`account.${provider}_user_id AS provider_user_id`)
      for (const { text } of statements.slice(2, 4)) {
        expect(text).toContain(`edge.${provider}_friend_id = account.${provider}_user_id`)
        expect(text).toContain(`edge.friend_${provider}_account_id IS NULL`)
      }
      expect(statements[2].text).toContain(`SET friend_${provider}_account_id = $1`)
    },
  )
})
