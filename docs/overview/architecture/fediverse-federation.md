# Fediverse Federation

The fediverse surface started as live-queried search (see FEDIVERSE.md).
Voucha now also serves WebFinger, NodeInfo, an ActivityPub actor and a signature-verified inbox,
delivers follow and like activities to remote followers, and links Bluesky accounts to reconcile
user follows. It does not publish Voucha posts or create Bluesky likes.

- [Protocol reality](reference-fediverse-federation-protocol-reality.md) covers what the protocols
  allow, how the existing model maps onto them, and the persistence boundary.
- The product `fediverse` flag is frontend-only; backend routes stay mounted.
