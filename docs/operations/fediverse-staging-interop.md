# Fediverse Staging Interoperability - Runbook

Validate Vouchington's public ActivityPub discovery, inbound follow lifecycle, Accept delivery, and
publishing against controlled Mastodon, Lemmy, and PeerTube instances on staging only.
Architecture is in [federation architecture](../overview/architecture/fediverse-federation.md). Staging keeps
[Basic Auth](cloudflare-worker-staging-auth.md) enabled; only the machine routes under test are exempt.

Needs a staging user, a Vouchington admin, deployment and log access, and admin access to each controlled
remote instance. Out of scope: provisioning remote servers, production, and Bluesky.

## Before you start

- Confirm the API, IO worker, and Cloudflare Worker all run the revision under test, and the
  `activitypub` domain of the `background` queue is healthy.
- Use a dedicated Vouchington user with federation enabled and dedicated accounts on each remote. Keep
  hostnames, versions, actor URIs, and credentials in a private operator worksheet; never commit them.
- Servers are allowed unless blocked. To test a block, create or resolve the remote hostname through the
  fediverse instances API and append a `blocked` integration change; changes are append-only, so cleanup
  appends `allowed`. Record the prior status.
- `dig AAAA` each remote host. The API process does not fetch unknown actor keys; the IO worker
  performs that fetch after the signed request has been admitted to the queue.

## Contract under test

Supported: discovery (NodeInfo, WebFinger, actor), remote Follow of a Vouchington `Person`, signed `Accept`,
remote `Undo(Follow)`, deletion of a remote account, and new public posts with their edits and deletions. Unsupported,
and recorded as `unsupported` rather than a pass or failure: remote likes of Vouchington posts (posts are not
dereferenceable AP objects), a Vouchington user following a remote actor, and a Vouchington user liking a remote
object. Do not synthesize missing product workflows or add WebView fallbacks.

## Execution-path rollout

Reversible staging steps; no production flag changes.

1. With `api-egress-proxy.fediverse_search_enabled` false, record baseline search, instance
   classification, and signed inbox status behavior.
2. Enable the egress proxy flag. Verify search and NodeInfo classification keep the same response
   shapes, and check proxy latency, timeout, and provider-error telemetry.
3. Send one controlled signed activity and correlate the `202` with its `activitypub` job through
   protocol verification and processing. Queue admission is the acceptance
   boundary; if Valkey loses an accepted job, the sender is not expected to retry it.
4. Confirm the delivery completes without a PostgreSQL inbox work record or recovery sweep.
5. Continue only after each path is independently healthy.

## Execute

1. Record the deployed SHA, UTC start time, and each pre-test integration status.
2. Without staging Basic credentials, fetch `/.well-known/nodeinfo`, `/nodeinfo/2.0`, WebFinger for the
   Vouchington username, the actor document, and `/client-metadata.json`. Each must reach the application.
3. Send an unsigned `POST /ap/inbox` (also with an unknown-bot user agent). Expect the ActivityPub
   signature error and no `WWW-Authenticate` header: the route bypasses Basic Auth and the shared-IP
   edge buckets but not the origin's hostname, signature, or per-hostname controls. Wrong-method and
   neighboring `/ap/inbox/` paths must stay protected by their edge limiter.
4. From each remote, discover the Vouchington actor and Follow it. Confirm one active follow relation and one
   signed `Accept` whose object is the original Follow.
5. Unfollow from the remote. The signed `Undo(Follow)` must deactivate the relation without a mirrored
   outbound Follow.
6. Re-follow and confirm the remote inbox accepts the new signed `Accept`.
7. As the Vouchington user, publish a public discussion. After approval it must appear on the remote with its
   title, excerpt and "Reply on Vouchington" link. A comment and a followers-only post must not appear.
8. Edit the post. The remote must show the new text, marked as edited, once the edit is approved.
9. Unfollow from the remote, then delete the post. The remote copy must disappear.
10. Follow again, publish once more, then turn the setting off. The remote must drop the profile and its
    posts. Turn it on again and confirm the profile can be found and followed.
11. After each implementation, check the queue and Sentry for delivery failures. Investigate any new
    terminal failure before calling the row a pass.

## Evidence

Per executed cell, keep redacted evidence only: deployed SHA and UTC time; remote software, exact
version, and a stable redacted hostname alias; activity and request IDs (no signed headers or tokens); local and remote
observations; and `pass`, `fail`, or `unsupported` with a short reason. A run passes when every
applicable cell has evidence, no credentials leaked, test state is cleaned up, and Sentry shows no
unexplained delivery failures. Attach the matrix to the PR Shepherd Journal and the tracking issue.

## Rollback and cleanup

1. Disable the egress proxy flag; verify the pre-rollout statuses and direct paths return.
2. Send `Undo(Follow)` from every remote still following, then disable federation for the Vouchington user.
3. Restore each prior integration status by appending a change; never edit the projection column.
4. Revoke temporary remote sessions and delete worksheets. Confirm no follow remains active, no
   ActivityPub job is waiting, active, or failed, and no new Sentry delivery failure appeared.
