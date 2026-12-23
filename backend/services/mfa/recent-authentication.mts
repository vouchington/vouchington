import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import {
  assertLiveSessionAuthority,
  withActiveAccountSession,
  type AccountChangeSession,
} from './active-account-session.mts'
import { lockSessionsAccountChangeWillWrite } from './account-change.mts'
import { assertAccountChangeProofFormat, assertFreshReAuth } from './re-auth.mts'
import { sessionReloginRequired } from '@services/jwt-session/device-authority'

/** What a signed-in member presents for an action that a session alone must not allow. */
export type ReAuthenticationClaim = {
  userId: string
  session: AccountChangeSession
  reAuthToken: string | undefined
  uiLocale?: string | null
}

/**
 * Evidence that this open transaction consumed the member's one-use proof. The class is not
 * exported, so only the functions below can make one, and a function that takes it cannot run
 * without the check. `Purpose` keeps the two kinds from being passed for one another.
 */
class ConsumedProof<Purpose extends 'access' | 'account-deletion'> {
  readonly #userId: string
  readonly #purpose: Purpose
  #query: TransactionQuery | undefined

  constructor(userId: string, purpose: Purpose, query: TransactionQuery) {
    this.#userId = userId
    this.#purpose = purpose
    this.#query = query
  }

  get userId(): string {
    return this.#userId
  }

  get purpose(): Purpose {
    return this.#purpose
  }

  /** The transaction that consumed the proof, so the change commits or rolls back with it. */
  get query(): TransactionQuery {
    if (!this.#query) throw new Error('Recent authentication is only valid inside its transaction')
    return this.#query
  }

  close(): void {
    this.#query = undefined
  }
}

/** Lets an unsuspended member issue a credential or grant an app access. */
export type RecentAuthentication = ConsumedProof<'access'>

/** Lets a member delete their own account, suspended or not. Nothing that grants access takes it. */
export type AccountDeletionAuthentication = ConsumedProof<'account-deletion'>

/**
 * The only way to obtain a `RecentAuthentication`. Unlike an account change, issuing a credential
 * or granting access leaves the member's other sessions signed in.
 */
export async function withRecentAuthentication<T>(
  claim: ReAuthenticationClaim,
  work: (authentication: RecentAuthentication) => Promise<T>,
): Promise<T> {
  const { userId, session, reAuthToken } = claim
  assertAccountChangeProofFormat(reAuthToken)
  return withActiveAccountSession(userId, session, async query => {
    await assertFreshReAuth(userId, session, reAuthToken, query)
    return withConsumedProof(new ConsumedProof(userId, 'access', query), work)
  })
}

/**
 * The only way to obtain an `AccountDeletionAuthentication`. A suspended member keeps the right to
 * delete their account, so this one path does not refuse them. `lockAccount` takes the deletion's own
 * user-row lock first; the sessions the deletion revokes are locked next, as in other account changes.
 */
export async function withAccountDeletionAuthentication<Locked, T>(
  claim: ReAuthenticationClaim,
  lockAccount: (query: TransactionQuery) => Promise<Locked>,
  work: (authentication: AccountDeletionAuthentication, locked: Locked) => Promise<T>,
): Promise<T> {
  const { userId, session, reAuthToken } = claim
  assertAccountChangeProofFormat(reAuthToken)
  return runWithTransaction(undefined, async query => {
    const locked = await lockAccount(query)
    await assertLiveSessionAuthority(userId, session, query)
    if (!(await lockSessionsAccountChangeWillWrite(query, userId, session.sid)))
      throw sessionReloginRequired()
    await assertFreshReAuth(userId, session, reAuthToken, query)
    return withConsumedProof(new ConsumedProof(userId, 'account-deletion', query), authentication =>
      work(authentication, locked),
    )
  })
}

async function withConsumedProof<Purpose extends 'access' | 'account-deletion', T>(
  authentication: ConsumedProof<Purpose>,
  work: (authentication: ConsumedProof<Purpose>) => Promise<T>,
): Promise<T> {
  try {
    return await work(authentication)
  } finally {
    authentication.close()
  }
}
