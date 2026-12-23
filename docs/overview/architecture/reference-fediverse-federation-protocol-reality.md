# Fediverse Federation reference

[Back to Fediverse Federation](fediverse-federation.md)

## Protocol reality

"The fediverse" is not one protocol. Mastodon, Lemmy, and PeerTube speak **ActivityPub**:
server-to-server delivery via actor documents, inboxes/outboxes, and HTTP signatures. Bluesky speaks
**AT Protocol**, a different mechanism entirely — a single ActivityPub actor cannot follow or like on
Bluesky. Outbound work therefore splits into two mechanisms:

- **ActivityPub** (Mastodon/Lemmy/PeerTube) — server-to-server delivery via a resurrected Vouchington AP
  actor (Phase C). Federates Vouchington **users** as AP actors first; source/topic actors are secondary.
- **AT Protocol** (Bluesky) — per-user OAuth account-linking; Vouchington acts as a client and reconciles
  user follows via `app.bsky.graph.follow` (Phase D). A Bluesky like requires the target record's AT
  URI and CID. Vouchington never publishes its posts to Bluesky, so it has no valid strong reference for
  generic like propagation.

## Persistence boundary

Federation never persists fediverse **content** — remote posts, videos, profiles, and statuses stay
live-queried on every search or read and are never mirrored into local entity tables. Only the state
federation itself needs is ever stored: the instance directory and its votes (classification
metadata, not content), follows, AP actor keys (encrypted via `@modules/token-secrets`), inbox-dedup
references, and Bluesky linked-account tokens keyed by DID rather than handle, since handles are
mutable. Inbound likes live in an isolated ledger, deliberately never `post_votes`, so a remote
actor can never move local ranking.

Content ingestion — turning remote posts or videos into local Vouchington entities — stays out of scope
("search now, ingest trusted later").
