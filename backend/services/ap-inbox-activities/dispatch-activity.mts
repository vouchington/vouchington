import {
  getEntityRelationMetadataOrThrow,
  softDeleteEntityRelation,
  upsertEntityRelation,
} from '@services/entity-relations'
import { enqueueDeliverAcceptActivity } from '@queues/activitypub/enqueues/delivery'
import type { RemoteActorRow } from '@services/remote-actors'
import type { InboundActivity } from './parse-activity.mts'
import { beginTransaction, type QueryOptions } from '@data-stores/psql'
import {
  getEmbeddedFollow,
  resolveFederatedTargetUserId,
  resolveUndoTargetUserId,
} from './dispatch-targets.mts'
import {
  endRemoteActorFollows,
  isCurrentRemoteFollowCycle,
  markRemoteFollowUndone,
  reserveRemoteFollowCycle,
  readRemoteFollowCyclePointer,
  retireRemoteFollowCycle,
} from './follow-cycles.mts'
import { isRemoteAccountDeletion } from './supported-activities.mts'

export type InboundPostCommitAction = {
  type: 'send-follow-accept'
  remoteActor: RemoteActorRow
  activity: InboundActivity
  targetUserId: string
}

const FOLLOW_RELATION = {
  subjectType: 'remote_actor',
  objectType: 'user',
  predicate: 'follow',
} as const

// Maps inbound Follow, Undo(Follow) and account deletion onto the remote_actor -> user -> follow
// entity relation with `origin: 'remote'`, so an inbound follow never causes an outbound one. The
// inbox drops every other type before it is queued.
export async function dispatchInboundActivity(
  remoteActor: RemoteActorRow,
  activity: InboundActivity,
  options: QueryOptions = {},
): Promise<InboundPostCommitAction | undefined> {
  if (!options.query) {
    await using query = await beginTransaction()
    const action = await dispatchInboundActivity(remoteActor, activity, { query })
    await query.commit()
    return action
  }
  if (activity.type === 'Follow') {
    return recoverDuplicateFollow(remoteActor, activity, options)
  }
  if (isRemoteAccountDeletion(activity)) {
    await endRemoteActorFollows(remoteActor.id, options)
    return undefined
  }
  if (activity.type !== 'Undo') return undefined

  const embeddedFollow = getEmbeddedFollow(activity.object)
  if (embeddedFollow) {
    await handleUndoFollow(remoteActor, embeddedFollow.id, embeddedFollow.object, options)
  }
  return undefined
}

// A duplicate may become applicable after target opt-in. The per-activity cycle preserves
// earlier Undo state and fences a concurrent Undo before any relation write or Accept.
export async function recoverDuplicateFollow(
  remoteActor: RemoteActorRow,
  activity: InboundActivity,
  options: QueryOptions,
): Promise<InboundPostCommitAction | undefined> {
  const targetUserId = await resolveFederatedTargetUserId(activity.object, options)
  if (!targetUserId) return undefined
  const cycle = await reserveRemoteFollowCycle(activity.id, remoteActor.id, targetUserId, options)
  if (cycle.isUndone) return undefined
  if (!cycle.isNew) {
    return (await isCurrentRemoteFollowCycle(remoteActor.id, targetUserId, cycle.id, options))
      ? { type: 'send-follow-accept', remoteActor, activity, targetUserId }
      : undefined
  }
  const previousCycleId = await readRemoteFollowCyclePointer(remoteActor.id, targetUserId, options)
  if (previousCycleId) await retireRemoteFollowCycle(previousCycleId, options)
  const installed = await upsertEntityRelation(
    null,
    getEntityRelationMetadataOrThrow(FOLLOW_RELATION),
    { id: remoteActor.id },
    [{ id: targetUserId }],
    {
      origin: 'remote',
      ...options,
      remoteFollowCycle: { expectedId: previousCycleId, nextId: cycle.id },
    },
  )
  if (!installed.length) await retireRemoteFollowCycle(cycle.id, options)
  return { type: 'send-follow-accept', remoteActor, activity, targetUserId }
}

// Acknowledges an inbound Follow (Phase C-followup): most implementations (Mastodon included) leave
// a follow relationship "pending" until they receive an Accept referencing this Follow's own id, so
// omitting this leaves every inbound follow permanently unconfirmed on the sender's side. Called
// unconditionally on every successfully-dispatched Follow, and again on every duplicate delivery of
// one — including a resend of an already-active relation's Follow id — because the Accept
// acknowledges the *inbound activity*, not a local state transition. remoteActor.inbox_url/actor_uri
// (not the raw activity.actor string) are used since get-or-fetch.mts already validated them against
// the fetched actor document. The enqueue wrapper reports failures internally (see
// reportRejectedEnqueue); returning its promise makes completion observable without changing the
// route or durable-worker response contracts.
function sendFollowAccept(
  remoteActor: RemoteActorRow,
  activity: InboundActivity,
  targetUserId: string,
): ReturnType<typeof enqueueDeliverAcceptActivity> {
  return enqueueDeliverAcceptActivity({
    sourceUserId: targetUserId,
    inboxUrl: remoteActor.inbox_url,
    followActivityId: activity.id,
    followActorUri: remoteActor.actor_uri,
  })
}

export function dispatchInboundPostCommitAction(
  action: InboundPostCommitAction,
): ReturnType<typeof enqueueDeliverAcceptActivity> {
  return sendFollowAccept(action.remoteActor, action.activity, action.targetUserId)
}

async function handleUndoFollow(
  remoteActor: RemoteActorRow,
  followActivityId: string,
  followObject: unknown,
  options: QueryOptions,
): Promise<void> {
  const targetUserId = await resolveUndoTargetUserId(followObject, options)
  if (!targetUserId) return undefined
  const cycleId = await markRemoteFollowUndone(followActivityId, remoteActor, targetUserId, options)
  if (!cycleId) return
  await softDeleteEntityRelation(
    null,
    getEntityRelationMetadataOrThrow(FOLLOW_RELATION),
    { id: remoteActor.id },
    [{ id: targetUserId }],
    { origin: 'remote', expectedInboundFollowActivityRowId: cycleId, ...options },
  )
}
