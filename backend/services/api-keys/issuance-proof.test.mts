import { describe, expect, it } from 'vitest'
import { createApiKey } from './create.mts'
import { rotateApiKey } from './rotate.mts'
import { generateApiKey } from './generate.mts'
import type { RecentAuthentication } from '@services/mfa/recent-authentication'

/** Never called: the type check fails if any of these calls starts to compile. */
function issueWithoutRecentAuthentication(userId: string, keyId: string) {
  // @ts-expect-error a user id is not a re-authentication claim
  void createApiKey(userId, 'rss', 'Unconfirmed', ['rss:read'])
  // @ts-expect-error a user id is not a re-authentication claim
  void rotateApiKey(userId, keyId)
  // @ts-expect-error a new secret needs a RecentAuthentication
  generateApiKey('rss')
  // @ts-expect-error a RecentAuthentication cannot be written by hand
  const forged: RecentAuthentication = { userId, close: () => {} }
  return forged
}

describe('API key issuance', () => {
  it('has no signature that skips recent authentication', () => {
    expect(issueWithoutRecentAuthentication).toBeTypeOf('function')
  })
})
