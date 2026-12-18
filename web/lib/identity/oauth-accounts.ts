import type { PrivateIdentity } from '@/types/my'
import type { OAuthAccountInfo, OAuthProvider } from '@/types/user'

export type OAuthAccounts = Record<OAuthProvider, OAuthAccountInfo | null>

/** The linked OAuth account per provider, `null` where none is linked. */
export function oauthAccountsOf(identity: PrivateIdentity): OAuthAccounts {
  return {
    facebook: identity.facebook_account ?? null,
    apple: identity.apple_account ?? null,
    google: identity.google_account ?? null,
    x: identity.x_account ?? null,
    linkedin: identity.linkedin_account ?? null,
    microsoft: identity.microsoft_account ?? null,
    github: identity.github_account ?? null,
  }
}

export function hasOAuthAccount(accounts: OAuthAccounts): boolean {
  return Object.values(accounts).some(account => account !== null)
}
