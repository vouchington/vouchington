import {
  AP_CONTEXT,
  getActivityUri,
  getActorFollowersUri,
  getActorUri,
  getPostUri,
} from '@modules/activitypub-uris'
import { buildNoteHtml } from './note-html.mts'
import type { BuildActivityInput, OutboundActivityJson, PublishedNote } from './types.mts'

const PUBLIC_AUDIENCE = 'https://www.w3.org/ns/activitystreams#Public'

/** Builds the AS2 JSON body of an outbound activity. */
export function buildActivityJson(input: BuildActivityInput): OutboundActivityJson {
  const actor = getActorUri(input.sourceUserId)
  const envelope = { '@context': AP_CONTEXT, id: getActivityUri(input.activityId), actor }
  switch (input.activityType) {
    case 'Accept':
      // Our activity ids are not dereferenceable and the Follow's id belongs to the sender, so
      // embedding the Follow is the only shape every implementation can match.
      return {
        ...envelope,
        type: 'Accept',
        object: {
          id: input.followActivityId,
          type: 'Follow',
          actor: input.followActorUri,
          object: actor,
        },
      }
    case 'Create':
    case 'Update':
      return {
        ...envelope,
        type: input.activityType,
        ...audience(input.sourceUserId),
        object: buildNote(input.sourceUserId, input.note),
      }
    case 'Delete':
      return {
        ...envelope,
        type: 'Delete',
        ...audience(input.sourceUserId),
        object: { id: getPostUri(input.postId), type: 'Tombstone' },
      }
    case 'Leave':
      return { ...envelope, type: 'Delete', ...audience(input.sourceUserId), object: actor }
  }
}

function audience(userId: string) {
  return { to: [PUBLIC_AUDIENCE], cc: [getActorFollowersUri(userId)] }
}

// A Note, not an Article: Mastodon reduces an Article to its title and link.
function buildNote(userId: string, note: PublishedNote) {
  return {
    id: getPostUri(note.postId),
    type: 'Note',
    attributedTo: getActorUri(userId),
    ...audience(userId),
    url: note.url,
    published: note.publishedAt.toISOString(),
    // Mastodon records an edit only when `updated` is present.
    ...(note.revisedAt ? { updated: note.revisedAt.toISOString() } : {}),
    content: buildNoteHtml(note),
  }
}
