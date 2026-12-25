# Fediverse Federation

Vouchington serves WebFinger, NodeInfo, an ActivityPub actor and a signature-verified inbox,
accepts follows of people who opted in, sends those people's new public posts to the servers of their
followers, and lets a user prove which Bluesky account is theirs. It never sends a user's follows or
votes to other servers: remote servers ignore a follow or like of something they do not host, so
sending one has no effect.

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

A site-wide hostname block, by staff or from a URL blocklist, blocks the domain as a server too, so nobody
has to block it twice. A server's own block is kept on its topic: while it is blocked, that topic cannot be
merged away, moved to another hostname or given another type. An admin allows the server first, which
leaves a record.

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

## What is published

New public discussions, experiences, links and reviews of a person who opted in. Each goes out as a
`Note` with the title, a short excerpt and a "Reply on Vouchington" link: Mastodon reduces an `Article` to
a title and a link, and replies made elsewhere are not accepted, so the link says where to answer.
Comments, votes, anonymous posts, anything not visible to everyone and anything awaiting approval stay
here. Posts older than the opt-in are never sent.

`activitypub_post_publications` holds what other servers were last told about each post. Every
publication change compares the post with that row and records at most one next activity:

- An edit is sent once it is approved. While it is under review, servers keep the approved text.
- A post that is deleted, rejected, made private, or whose author is suspended is withdrawn with a
  `Delete`. This is final: Mastodon refuses an object id it has seen deleted, so making the post
  public again does not send it again. Archiving a community is not a deletion.
- An edit made while the post itself is still going out waits for that to end.

Delivery reads the post again when it sends, so a job enqueued before a post was hidden sends nothing.

`activitypub_recipient_inboxes` holds the servers that received something from each person. A `Create`
goes to current followers. An edit or a deletion goes to every recorded server, because a server keeps
its copy after its last follower leaves.

Turning the setting off, or deleting the account, ends the remote follows and sends each recorded server
a `Delete` of the actor, which removes the account and its posts there. Turning it on again normally starts
without followers. Someone who changes their mind within moments keeps the follows that had not ended here
yet, because no further goodbye goes out once they are back. Posts from before the return get no more
edits. A server that never got the
goodbye still holds those posts, so a return checks each of them and withdraws the ones removed
meanwhile. A server that does not answer is retried for 30 days and then given up.

Post object ids (`/ap/posts/<id>`) are not served. Servers of followers receive the post directly, but a
boost to a server without a follower does not show it.

- [Protocol reality](reference-fediverse-federation-protocol-reality.md) covers what the protocols
  allow, how the existing model maps onto them, and the persistence boundary.
- The product `fediverse` flag is frontend-only; backend routes stay mounted.
