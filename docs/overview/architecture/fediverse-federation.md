# Fediverse Federation

Vouchington serves WebFinger, NodeInfo, an ActivityPub actor and a signature-verified inbox,
accepts follows from remote accounts, and links Bluesky accounts to reconcile user follows. It does
not publish Vouchington posts, and it never sends a user's follows or votes to other servers: remote
servers ignore a follow or like of something they do not host, so sending one has no effect.

- [Protocol reality](reference-fediverse-federation-protocol-reality.md) covers what the protocols
  allow, how the existing model maps onto them, and the persistence boundary.
- The product `fediverse` flag is frontend-only; backend routes stay mounted.
