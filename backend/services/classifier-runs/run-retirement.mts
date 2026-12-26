import { beginTransaction } from '@data-stores/psql'
import { settleClassifierRunRequest } from './run-requests.mts'
import type { ClassifierRunAdapter, ClassifierRunSubject } from './types.mts'

/** An unsettled request the adapter's sweep eligibility rejected, with the content it asked for. */
export type IneligibleClassifierRunRequest = {
  subject: ClassifierRunSubject
  inputSha256: Buffer
}

/**
 * Check each request in its own transaction. Mark it stale if the adapter finds the subject
 * ineligible or observes a different content digest. A matching request may still be waiting
 * for a prerequisite such as an embedding and stays pending.
 *
 * The eligibility read need not lock the subject. Re-approval or a same-content feed update
 * can re-arm a retired request. A content change produces a new request.
 */
export async function retireIneligibleClassifierRunRequests<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  [request, ...rest]: readonly IneligibleClassifierRunRequest[],
): Promise<void> {
  if (!request) return
  await retireIfTerminal(adapter, request)
  await retireIneligibleClassifierRunRequests(adapter, rest)
}

async function retireIfTerminal<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  request: IneligibleClassifierRunRequest,
): Promise<void> {
  await using query = await beginTransaction()
  const current = await adapter.lockCurrent(query, request.subject)
  if (current?.inputSha256.equals(request.inputSha256)) return
  await settleClassifierRunRequest(query, adapter.slug, request.subject, {
    kind: 'stale',
    inputSha256: request.inputSha256,
  })
  await query.commit()
}
