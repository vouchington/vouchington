// Duplicated (not imported) from @queues/activitypub's job-data shapes so this
// business-logic package stays independent of the queue package — services must not depend on
// queues (backend/AGENTS.md's module-structure layering: services -> modules/data-stores only).
// Field names are kept identical on purpose so a queue job's data satisfies this input type
// structurally, with no adapter code needed at the worker call site.
//
// Acknowledges one inbound Follow. sourceUserId is the local followed user (the Accept's actor);
// followActivityId/followActorUri identify the original inbound Follow being accepted, embedded
// in the Accept's object per the AS2 Follow/Accept handshake.
export type BuildActivityInput = {
  activityId: string
  activityType: 'Accept'
  sourceUserId: string
  followActivityId: string
  followActorUri: string
}

export type OutboundActivityJson = Record<string, unknown>
