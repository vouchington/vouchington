import { v7 } from 'uuid'
import { beginTransaction } from '@data-stores/psql'
import { createTestAccountChangeActor } from './account-change.mts'
import {
  getTestBlueskyCompletionProofVerifier,
  insertTestBlueskyLinkedAccount,
} from './entities/bluesky-linked-accounts.mts'
import { createNativeCompletionToken } from '../services/bluesky-accounts/native-completion-token.mts'
import { persistNativeBlueskyLinkCompletion } from '../services/bluesky-accounts/native-completion-persistence.mts'
import { unlinkBlueskyAccount } from '../services/bluesky-accounts/unlink.mts'

export async function createNativeBlueskyLinkCompletion(input: {
  flowId: string
  userId: string
  did: string
}): Promise<string> {
  const { token, tokenHash } = createNativeCompletionToken(input.flowId)
  await persistNativeBlueskyLinkCompletion({ ...input, tokenHash })
  return token
}

/** A real native handoff admitted by an active user/session/device fixture. */
export async function createTestNativeBlueskyCompletionFixture(userId: string) {
  const flowId = v7()
  const { session } = await createTestAccountChangeActor(userId)
  const account = await insertTestBlueskyLinkedAccount({
    userId: null,
    linkingUserId: userId,
    authorizationId: flowId,
    nativeFlowId: flowId,
    initiatingSessionId: session.sid,
  })
  const token = await createNativeBlueskyLinkCompletion({
    flowId,
    userId,
    did: account.bluesky_did,
  })
  return {
    flowId,
    token,
    did: account.bluesky_did,
    session,
    verifier: getTestBlueskyCompletionProofVerifier(flowId),
  }
}

/** Unlinks in a committed transaction, without the re-authentication the route adds. */
export async function unlinkTestBlueskyAccount(userId: string): Promise<void> {
  await using query = await beginTransaction()
  await unlinkBlueskyAccount(userId, query)
  await query.commit()
}
