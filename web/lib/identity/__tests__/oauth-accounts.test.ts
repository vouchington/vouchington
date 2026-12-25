import { describe, expect, it } from 'vitest'
import type { PrivateIdentity } from '@/types/my'
import { hasOAuthAccount, oauthAccountsOf } from '../oauth-accounts'

const identity: PrivateIdentity = {
  is_fediverse_federation_enabled: false,
  id: 'u1',
  username: 'ada',
  profile_image_id: null,
  use_display_name_from: 'username',
}

describe('oauth accounts of an identity', () => {
  it('reports no linked account when every provider is absent', () => {
    const accounts = oauthAccountsOf(identity)
    expect(Object.values(accounts).every(account => account === null)).toBe(true)
    expect(hasOAuthAccount(accounts)).toBe(false)
  })

  it('reports the linked provider and only that one', () => {
    const github = { email_address: 'tests+github@voucha.ai' } as unknown as NonNullable<
      PrivateIdentity['github_account']
    >
    const accounts = oauthAccountsOf({ ...identity, github_account: github })
    expect(accounts.github).toBe(github)
    expect(accounts.google).toBeNull()
    expect(hasOAuthAccount(accounts)).toBe(true)
  })
})
