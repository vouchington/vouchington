# Fediverse Federation reference

[Back to Fediverse Federation](fediverse-federation.md)

## Protocol reality

"The fediverse" is not one protocol. Mastodon, Lemmy, and PeerTube speak **ActivityPub**:
server-to-server delivery via actor documents, inboxes/outboxes, and HTTP signatures. Bluesky speaks
**AT Protocol**, a different mechanism entirely — a single ActivityPub actor cannot follow or like on
Bluesky. Outbound work therefore splits into two mechanisms:

- **ActivityPub** (Mastodon/Lemmy/PeerTube) — server-to-server delivery via a resurrected Vouchington AP
  actor (Phase C). Federates Vouchington **users** as AP actors first; source/topic actors are secondary.
- **AT Protocol** (Bluesky) — per-user OAuth sign-in that proves which account is the user's. Writing
  follows or likes to Bluesky would need lasting write access to the whole account, and a Bluesky like
  also needs a Bluesky record to point at, which a Vouchington post is not.

## Persistence boundary

Federation never persists fediverse **content** — remote posts, videos, profiles, and statuses stay
live-queried on every search or read and are never mirrored into local entity tables. Only the state
federation itself needs is ever stored: the instance directory and its votes (classification
metadata, not content), follows, which posts were published and which servers received something from
each member, AP actor keys (encrypted via `@modules/token-secrets`), inbox-dedup
references, and linked Bluesky accounts keyed by DID rather than handle, since handles are mutable. Likes from other servers are ignored, so a remote actor can never move local ranking.

Content ingestion — turning remote posts or videos into local Vouchington entities — stays out of scope
("search now, ingest trusted later").
