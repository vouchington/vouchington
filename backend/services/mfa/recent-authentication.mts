import type { TransactionQuery } from '@data-stores/psql'
import { withActiveAccountSession, type AccountChangeSession } from './active-account-session.mts'
import { assertAccountChangeProofFormat, assertFreshReAuth } from './re-auth.mts'

/** What a signed-in member presents to issue a long-lived credential. */
export type ReAuthenticationClaim = {
  userId: string
  session: AccountChangeSession
  reAuthToken: string | undefined
  uiLocale?: string | null
}

/**
 * Evidence that this open transaction consumed the member's one-use proof. The class is not
 * exported, so only `withRecentAuthentication` can make one, and a function that takes it cannot run
 * without the check.
 */
class RecentAuthentication {
  readonly #userId: string
  #query: TransactionQuery | undefined

  constructor(userId: string, query: TransactionQuery) {
    this.#userId = userId
    this.#query = query
  }

  get userId(): string {
    return this.#userId
  }

  /** The transaction that consumed the proof, so the credential commits or rolls back with it. */
  get query(): TransactionQuery {
    if (!this.#query) throw new Error('Recent authentication is only valid inside its transaction')
    return this.#query
  }

  close(): void {
    this.#query = undefined
  }
}

export type { RecentAuthentication }

/**
 * The only way to obtain a `RecentAuthentication`. Unlike an account change, issuing a credential
 * leaves the member's other sessions signed in.
 */
export async function withRecentAuthentication<T>(
  claim: ReAuthenticationClaim,
  work: (authentication: RecentAuthentication) => Promise<T>,
): Promise<T> {
  const { userId, session, reAuthToken } = claim
  assertAccountChangeProofFormat(reAuthToken)
  return withActiveAccountSession(userId, session, async query => {
    await assertFreshReAuth(userId, session, reAuthToken, query)
    const authentication = new RecentAuthentication(userId, query)
    try {
      return await work(authentication)
    } finally {
      authentication.close()
    }
  })
}
