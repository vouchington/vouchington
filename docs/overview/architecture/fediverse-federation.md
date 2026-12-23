# Fediverse Federation

Vouchington serves WebFinger, NodeInfo, an ActivityPub actor and a signature-verified inbox,
accepts follows from remote accounts, and lets a user prove which Bluesky account is theirs. It does
not publish Vouchington posts, and it never sends a user's follows or votes to other servers: remote
servers ignore a follow or like of something they do not host, so sending one has no effect.

A Bluesky link is identity only. Vouchington reads the account's permanent DID and the handle that
resolves to it in both directions, then revokes the tokens and stores neither. It cannot read from or
write to the account, so unlinking has nothing to undo at Bluesky. "Share on Bluesky" opens
Bluesky's own composer with the post's title and link; the person sends it there. It is offered only
for approved posts that everyone can see.

- [Protocol reality](reference-fediverse-federation-protocol-reality.md) covers what the protocols
  allow, how the existing model maps onto them, and the persistence boundary.
- The product `fediverse` flag is frontend-only; backend routes stay mounted.
