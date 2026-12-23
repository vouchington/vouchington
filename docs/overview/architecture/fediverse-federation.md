# Fediverse Federation

Vouchington serves WebFinger, NodeInfo, an ActivityPub actor and a signature-verified inbox,
accepts follows of people who opted in, and lets a user prove which Bluesky account is theirs. It does
not publish Vouchington posts, and it never sends a user's follows or votes to other servers: remote
servers ignore a follow or like of something they do not host, so sending one has no effect.

A Bluesky link is identity only. Vouchington reads the account's permanent DID and the handle that
resolves to it in both directions, then revokes the tokens and stores neither. It cannot read from or
write to the account, so unlinking has nothing to undo at Bluesky. "Share on Bluesky" opens
Bluesky's own composer with the post's title and link; the person sends it there. It is offered only
for approved posts that everyone can see.

Following is off until a person turns it on in `/my/identity`. The actor id is the permanent user id, so
a username change keeps followers; the username is published as `preferredUsername` because Mastodon
builds the `@name@domain` address from it and rejects an actor without one.

## Which servers

Any server may follow, except one an admin blocked. An allowlist would have made the feature useless
on the many small servers people run, and follows are cheap to accept: each source address and each
server has a rate limit, and unverified deliveries can fill only half the backlog. A block covers the
server's subdomains and both directions: its deliveries are refused, and nothing more is sent to it.

An actor's inbox must be on the host of the actor itself. Otherwise a follow could point our
deliveries at a third party, and a block could be avoided by naming an inbox elsewhere.

## What is accepted

Only a follow, an unfollow, and the deletion of a remote account that follows someone here. A server
with one follower also sends its members' posts, likes and edits; these get a `202` and are dropped
before any signature check, queue job or row. A deleted account's document is gone, so its deletion is
checked against the last key we stored.

Looking up a new sender is signed as the local account it follows, because servers in authorized-fetch
mode refuse unsigned lookups. Vouchington's own actor documents stay readable without a signature, so two
such servers never wait on each other. The IO worker makes these requests.

- [Protocol reality](reference-fediverse-federation-protocol-reality.md) covers what the protocols
  allow, how the existing model maps onto them, and the persistence boundary.
- The product `fediverse` flag is frontend-only; backend routes stay mounted.
