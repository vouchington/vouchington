# Account Deletion

## Overview

Users can delete their accounts from the account settings page (`/my/data`). This feature satisfies
GDPR "Right to Erasure" and CCPA "Right to Delete" requirements. Data export has its own
[requirements](./ACCOUNT-DATA-EXPORT.md).

---

## Account Deletion

- Users can delete their own account from account settings
- Account invisibility, profile scrubbing, and access revocation are immediate and irreversible;
  high-volume erasure continues durably in the background
- Before deletion completes, the user must confirm by typing the phrase `delete my account`
- Deleting your own account also needs a fresh sign-in check, so a session alone cannot do it. Any
  method the member signs in with can confirm, and suspended members can confirm too, so no one is
  locked out of deletion. The one-use proof is spent in the transaction that starts the deletion.
- Native clients expose the same in-app deletion flow: Windows through .NET MAUI settings, and
  macOS plus Android-via-Swift through the shared Swift settings surface. Native clients must not
  redirect to web for account deletion.
- Posts created by the deleted user are attributed to `[deleted]` (a system tombstone account)
- Bookmarks, votes, follows, saves, and other user-specific data are permanently removed
- The user is logged out immediately upon deletion
- Admins can delete any account

### Deletion Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Deleting: DELETE returns 202 after deleted_at and direct PII scrub commit
    Deleting --> SoftDeleted: bounded durable phases and required provider cleanup complete
    SoftDeleted --> HardDeleted: dataRetentionCleanup cron, after the retention period
    HardDeleted --> [*]
```

The request transaction sets `users.deleted_at`, scrubs direct profile and verification PII, and
creates the durable deletion request before the API returns `202`. Existing active-user predicates
therefore hide the account immediately. Cache-backed ID, username, private-user, and public-user
reads confirm that the cached user's database row is still active before returning it, so a stale
Valkey entry cannot bypass that privacy fence. The request boundary also attempts the durable
Cloudflare user-tag purge immediately after commit. A successful purge completes its recorded work;
a failed purge remains pending for the background deletion worker instead of being acknowledged.

Writers of user-owned deletion data reject deleted owners. Writers that take the user-scoped lock
finish in-flight writes before the deletion fence. Ballot writers check that the voter is active and
can finish an in-flight ballot after the fence. The scheduled recovery pass handles those ballots.

The `user-deletions` worker then commits one bounded phase page at a time. The internal completion
marker is written only after every database phase, relation recomputation, Stripe sanitization,
export-object deletion, and Cloudflare user-tag purge completes.

The daily `data-retention-cleanup-daily` cron permanently deletes a soft-deleted row after the retention period
only when its deletion request is complete and no legal-process preservation hold is open. Releasing
the hold makes the row eligible from its original `deleted_at`; the retention clock does not restart.
The purge reassigns FK references that lack `ON DELETE
CASCADE`/`SET NULL` (for example verified identities) before the
hard delete. Before removing the account, the same transaction revokes every retained administrator
grant with reason `account_hard_deleted`, terminalizes its source state, and closes any open
activation period without allowing its end to precede its start. Identity-verification attempt rows
are similarly reassigned to the tombstone for both
the attempted account and the administrator who issued a support grant; this retains an anonymized
payment/support audit without retaining either deleted account identifier.
The daily retention cleanup eventually removes those tombstoned attempts, completed deletion
requests, and released preservation holds after their respective legal-record windows. Open holds
continue to block final account deletion and are never eligible for this cleanup.

### Classifier evaluation cases

An evaluation set keeps the source title and body without author metadata while the source and set
exist. Post snapshots can also include image captions, experience bonus requirements and
outcome text. RSS snapshots include the media type.

Account deletion clears the user’s links as a set creator, case curator or run requester.
It also deletes their pending evaluation jobs and any partial observations stored with those jobs.
Deleting a source post or RSS item starts a 90-day retention window for its cases.
The API, interface and exports immediately show `[source deleted]` in place of the text.
The platform runner can still replay the frozen input during that window. Physical purge
does not restart the clock. The background worker owns case retention. Its daily
`evals-expire-cases` job removes expired cases in
bounded batches, oldest first. Their attempts and frozen labels are deleted with them.
Per-attempt pass, fail and error outcomes remain with the run without the source text.
Threshold calibration is unavailable when the run has lost a planned case.
Removing the set deletes its cases immediately.

A case captured from a story, by story ID or through a story post, records that story. It holds the
story title and its article headlines and summaries, so deleting the story applies the same rules as
deleting a source post or RSS item. A case captured through a story post also follows the post.
Retention follows the story, not each frozen article: deleting one article while its story stays
does not change the case. The other candidates frozen in a story clustering case are treated the
same way, and only the incoming item is tracked. Hand-written custom cases have no source.

### Deletion Cascade

1. The request transaction creates the audit and lifecycle records, sets `deleted_at`, clears the
   username and profile/verification PII, and records required provider cleanup.
2. Authored and contributed post-publication preimages are captured in bounded pages before authored
   posts are reassigned to the tombstone `deleted` user.
3. Active lists, configured election votes, and user-subject relations are removed in bounded pages.
4. Entity-relation votes are removed in bounded pages, and the affected relations are recomputed.
5. Email addresses, phone numbers, passkeys, social links, OAuth PII, Bluesky data, referral
   attribution, export attempt keys, and [OAuth credentials](../security/OAUTH-AUTHORIZATION-SERVER.md#account-deletion)
   are drained idempotently. Export request history remains with its user references cleared.
6. Stripe customers and ready export objects are sanitized/deleted from durable work records, and
   the Cloudflare user cache tag is purged.
7. A final transaction verifies every phase is empty, performs an independent residual-data sweep
   across deletion-owned tables and OAuth credentials, and marks the request complete only when
   both checks are empty. It also clears the copied prior username and completed provider work
   keys while retaining non-identifying audit metadata and timestamps. Request and audit history
   follow their respective retention windows.

Once an account reaches finalization, scheduled account-deletion recovery revisits it in bounded
ballot pages, even if a late ballot has prevented finalization from completing. This removes an
in-flight ballot that commits after the drain, including its network, device, session, and user-agent
references. Backlog and worker availability determine how soon a late ballot is removed.

A Stripe response that the customer is already missing is treated as successful idempotent
cleanup. Other provider failures leave the durable work item pending and
block the internal completion marker while the immediate database privacy fence remains in effect.

### Deletion Refusals

`DELETE /api/v1/users/:idOrSlug` returns `409` with one message, `Account deletion is blocked while
a copyright incident or legal hold is unresolved`, for the account holder and for an administrator
alike, in any of these cases:

- an unresolved qualifying court or CCB hold covers a placement the account owns (in
  [copyright notices](../moderation/COPYRIGHT-NOTICES.md)); or
- an administrator has an open **legal-process preservation hold** on the account (below).

The check runs in the request transaction under the `users` row lock, before the
privacy fence, so a refused request changes nothing. The single message does not say which case
applies, so it does not tell the account holder that legal process exists. The immediate erasure
phases act only on accounts that are already soft-deleted and do not check preservation holds. A
conflicting hold and hard delete cannot both commit: the final purge re-checks the hold under the
account row lock before deleting.
Accepted limitation (owner decision, 2026-11-22): a hold placed after an intermediate page's eligibility
read and before that page commits does not stop that page. At most one bounded page of rows is deleted,
and the next page sees the hold and stops. The hold is a manual administrator action, so the window is very
unlikely to be hit, and the loss is one page on an account that is already partly purged.

An operative repeat-infringer incident does not block deletion. The normal deletion phases erase
the account's personal data. Incident rows and repeat-infringer review outcomes and dates remain
linked to `retained_user_identities` as the minimal 17 USC 512(i) record. Staff may finish an open
review after deletion; a restrict or terminate outcome is recorded without attempting to suspend
the deleted account.

A preservation hold preserves what remains of an account while the owner decides, on a lawyer's
advice, what a subpoena requires (see the
[§512(h) runbook](../../runbooks/copyright-notices.md#dmca-512h-subpoenas)). It stores who
placed it, when, an encrypted short matter reference, and who released it and when. It has no
duration or scope, because the owner decides both. Release writes the release columns once; the
history then follows its legal-record retention window. All three user references target
`retained_user_identities` with `ON DELETE RESTRICT`: the history survives the account's hard
delete while retained, a released hold never blocks it, and an open hold cannot be removed by
deleting the user.
An administrator can place or release a hold while the `users` row is soft-deleted. The administrator
uses `/user/<id>/admin`, which renders only the account id and preservation-hold controls for such an
account. Once the final purge removes the `users` row, hold changes are refused with `404`. An open
hold pauses that final purge only: deletion phases that began immediately after soft deletion keep
running, and may already have erased personal data before legal process arrives.
