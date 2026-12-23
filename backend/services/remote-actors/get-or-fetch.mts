import { beginTransaction, read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import createHttpError from 'http-errors'
import {
  fetchRemoteActorDocument,
  RemoteActorFetchAvailabilityError,
  type RemoteActorDocument,
  type FetchRemoteActorDocumentDeps,
} from './fetch-remote-actor-document.mts'

export interface RemoteActorRow {
  id: string
  actor_uri: string
  key_id: string
  public_key_pem: string
  inbox_url: string
  shared_inbox_url: string | null
  fetched_at: Date
  created_at: Date
  updated_at: Date
}

const REMOTE_ACTOR_CACHE_TTL_MS = 60 * 60 * 1000 // 1 hour
const REMOTE_ACTOR_STALE_KEY_FALLBACK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

export function isRemoteActorFresh(row: RemoteActorRow, now: () => number = Date.now): boolean {
  return getCacheAgeMs(row, now) < REMOTE_ACTOR_CACHE_TTL_MS
}

function canFallBackToStaleKey(row: RemoteActorRow, now: () => number): boolean {
  return getCacheAgeMs(row, now) < REMOTE_ACTOR_STALE_KEY_FALLBACK_MAX_AGE_MS
}

function getCacheAgeMs(row: RemoteActorRow, now: () => number): number {
  const nowMs = now()
  if (!Number.isFinite(nowMs)) {
    throw new TypeError('Remote actor cache clock must return a finite timestamp')
  }
  return nowMs - row.fetched_at.getTime()
}

export async function getRemoteActorByKeyId(keyId: string): Promise<RemoteActorRow | null> {
  const { rows } = await read<RemoteActorRow>(sql`/* getRemoteActorByKeyId */
    SELECT actor.id, identity.actor_uri, actor.key_id, actor.public_key_pem,
           actor.inbox_url, actor.shared_inbox_url, actor.fetched_at, actor.created_at,
           actor.updated_at
    FROM remote_actors actor
    JOIN remote_actor_identities identity ON identity.id = actor.id
    WHERE actor.key_id = ${keyId}
      AND actor.deleted_at IS NULL
    LIMIT 1
  `)
  return rows[0] ?? null
}

// DB-only lookup for a previously verified durable inbox checkpoint. Inactive actors are terminal:
// retaining a delivery must never trigger a network refetch that could substitute a new identity.
export async function getCheckpointedRemoteActorByIdFromPrimary(
  id: string,
): Promise<RemoteActorRow | null> {
  const { rows } = await write<RemoteActorRow>(sql`/* getCheckpointedRemoteActorByIdFromPrimary */
    SELECT actor.id, identity.actor_uri, actor.key_id, actor.public_key_pem,
           actor.inbox_url, actor.shared_inbox_url, actor.fetched_at, actor.created_at,
           actor.updated_at
    FROM remote_actors actor
    JOIN remote_actor_identities identity ON identity.id = actor.id
    WHERE actor.id = ${id} AND actor.deleted_at IS NULL
    LIMIT 1
  `)
  return rows[0] ?? null
}

// Looks up a cached remote actor by the HTTP Signature `keyId`, fetching and persisting it on
// first sight, and refetching once the cached row goes stale (REMOTE_ACTOR_CACHE_TTL_MS) so a
// remote server's rotated key is eventually picked up rather than cached forever. The actor URI is
// derived by stripping the keyId's fragment (the common `<actorUri>#main-key` convention) — the
// fetched document's own publicKey.id is then required to match the requested keyId exactly, and
// its own id is required to match the derived actor URI, so a mismatched or spoofed keyId, or a
// document that claims a different actor's identity, is rejected rather than silently cached under
// the wrong identity.
export async function getOrFetchRemoteActorByKeyId(
  keyId: string,
  fetchDeps?: Partial<FetchRemoteActorDocumentDeps>,
  now: () => number = Date.now,
): Promise<RemoteActorRow> {
  const existing = await getRemoteActorByKeyId(keyId)
  if (existing && isRemoteActorFresh(existing, now)) return existing

  const actorUri = deriveActorUriFromKeyId(keyId)
  let document: RemoteActorDocument
  try {
    document = await fetchRemoteActorDocument(actorUri, fetchDeps)
  } catch (err) {
    if (err instanceof RemoteActorFetchAvailabilityError) {
      if (existing && canFallBackToStaleKey(existing, now)) return existing
    }
    throw err
  }

  if (document.keyId !== keyId) {
    throw createHttpError(
      422,
      "Remote actor document's publicKey.id does not match the requested keyId",
    )
  }
  if (document.actorUri !== actorUri) {
    throw createHttpError(422, "Remote actor document's id does not match the fetched actor URI")
  }
  return upsertRemoteActor(withSameHostInboxes(document))
}

// Whoever controls an actor document names the inbox we send to. Keeping it on the actor's own host
// stops a follow from aiming our deliveries at a third party, and means blocking a host covers both
// directions. A shared inbox elsewhere is optional, so it is dropped instead of refused.
function withSameHostInboxes(document: RemoteActorDocument): RemoteActorDocument {
  const { hostname } = new URL(document.actorUri)
  if (URL.parse(document.inboxUrl)?.hostname !== hostname) {
    throw createHttpError(422, 'Remote actor inbox is not on the host of the actor')
  }
  const isSharedInboxLocal =
    document.sharedInboxUrl !== null && URL.parse(document.sharedInboxUrl)?.hostname === hostname
  return isSharedInboxLocal ? document : { ...document, sharedInboxUrl: null }
}

function deriveActorUriFromKeyId(keyId: string): string {
  let url: URL
  try {
    url = new URL(keyId)
  } catch {
    throw createHttpError(422, 'keyId is not a valid URI')
  }
  url.hash = ''
  return url.toString()
}

async function upsertRemoteActor(document: RemoteActorDocument): Promise<RemoteActorRow> {
  await using query = await beginTransaction()
  // The conflict update holds the retained identity row lock through the cache insert.
  // If a root sweep deletes an unreferenced row first, this statement inserts a new identity.
  const { rows: identities } = await query<{ id: string }>(sql`/* reserveRemoteActorIdentity */
    INSERT INTO remote_actor_identities (actor_uri) VALUES (${document.actorUri})
    ON CONFLICT (actor_uri) DO UPDATE SET actor_uri = EXCLUDED.actor_uri
    RETURNING id
  `)
  const id = identities[0]!.id
  const { rows } = await query<Omit<RemoteActorRow, 'actor_uri'>>(sql`/* upsertRemoteActor */
    INSERT INTO remote_actors (id, key_id, public_key_pem, inbox_url, shared_inbox_url, fetched_at)
    VALUES (
      ${id}, ${document.keyId}, ${document.publicKeyPem},
      ${document.inboxUrl}, ${document.sharedInboxUrl}, CURRENT_TIMESTAMP
    )
    ON CONFLICT (id) DO UPDATE
      SET key_id = EXCLUDED.key_id,
          public_key_pem = EXCLUDED.public_key_pem,
          inbox_url = EXCLUDED.inbox_url,
          shared_inbox_url = EXCLUDED.shared_inbox_url,
          fetched_at = CURRENT_TIMESTAMP
      WHERE remote_actors.deleted_at IS NULL
    RETURNING id, key_id, public_key_pem, inbox_url, shared_inbox_url,
              fetched_at, created_at, updated_at
  `)
  if (!rows[0]) throw createHttpError(403, 'Remote actor is no longer active')
  await query.commit()
  return { ...rows[0], actor_uri: document.actorUri }
}
