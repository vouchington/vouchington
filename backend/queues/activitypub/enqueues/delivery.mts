import { createBackgroundEnqueue } from '@queues/background/enqueues'
import type { DeliverActivityData } from '@queues/background/enqueues/activitypub-domain'
import { ACTIVITYPUB_DELIVER_ACTIVITY_JOB } from '@queues/background/enqueues/activitypub-jobs'
import type { EnqueueReturnType } from '@voucha/types'
import { v5 as uuidv5 } from 'uuid'

export type { DeliverActivityData }

const enqueueDeliverActivityJob = createBackgroundEnqueue(ACTIVITYPUB_DELIVER_ACTIVITY_JOB)

type DeliverAcceptActivityInput = Pick<
  Extract<DeliverActivityData, { activityType: 'Accept' }>,
  'sourceUserId' | 'inboxUrl' | 'followActivityId' | 'followActorUri'
>

// Namespace for deriving Accept activity ids. Accept ids are already on the wire once sent, so
// this value is part of the federation contract and must never change.
const ACCEPT_ACTIVITY_ID_NAMESPACE = 'c3a4ee5c-0137-4c31-a396-53fe5b957c5b'

/**
 * The Accept's own activity id, derived from the local user it comes from and the inbound Follow it
 * acknowledges. A redelivered Follow is acknowledged again, and the remote must see the same Accept
 * id every time so it can treat the repeat as the one it already processed. No row stores this id:
 * the Follow id is the remote's, unique per follow request, and a re-follow after an Undo arrives
 * under a new Follow id and so gets a new Accept id.
 */
function getAcceptActivityId(
  input: Pick<DeliverAcceptActivityInput, 'sourceUserId' | 'followActivityId'>,
): string {
  return uuidv5(`${input.sourceUserId}\n${input.followActivityId}`, ACCEPT_ACTIVITY_ID_NAMESPACE)
}

// Acknowledges one specific inbound Follow. Deduplicated per original Follow id so a
// redelivered/duplicate inbound Follow (see dispatchInboundActivity's dedup ledger) cannot
// double-enqueue an Accept while one is in flight.
// Once that job finishes, a duplicate Follow sends the Accept again on purpose (the sender may have
// missed it), and the stable activity id makes the repeat idempotent for the remote.
export function enqueueDeliverAcceptActivity(input: DeliverAcceptActivityInput): EnqueueReturnType {
  return enqueueDeliverActivityJob(
    { ...input, activityId: getAcceptActivityId(input), activityType: 'Accept' },
    { deduplication: { id: `deliver_accept__${input.followActivityId}`, mode: 'simple' } },
  )
}
