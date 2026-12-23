import { AP_CONTEXT, getActivityUri, getActorUri } from '@modules/activitypub-uris'
import type { BuildActivityInput, OutboundActivityJson } from './types.mts'

// Builds the AS2 JSON body for an outbound Accept. It embeds the original Follow (id/actor/object)
// rather than a bare id reference: our own activity ids are not dereferenceable (see
// getActivityUri's doc comment), and the inbound Follow's id belongs to the sender, not us, so
// embedding is the only shape guaranteed to round-trip through every real-world implementation's
// Follow/Accept matching.
export function buildActivityJson(input: BuildActivityInput): OutboundActivityJson {
  const actor = getActorUri(input.sourceUserId)
  return {
    '@context': AP_CONTEXT,
    id: getActivityUri(input.activityId),
    type: input.activityType,
    actor,
    object: {
      id: input.followActivityId,
      type: 'Follow',
      actor: input.followActorUri,
      object: actor,
    },
  }
}
