# Account Data Export

Users can download a copy of their personal data from account settings (`/my/data`). This feature
satisfies GDPR "Right to Data Portability" and CCPA "Right to Know" requirements. See
[account deletion](./ACCOUNT-DELETION-DATA-REQUEST.md) for the separate erasure lifecycle.

## Data Export

- Users can request a download of all their personal data from account settings.
- Native clients expose the in-app request, status refresh, and ready export download link from the
  settings account-data section.
- Only one active export request is allowed at a time for each requester.
- Export is prepared as a background job and may take a few minutes.
- The web UI receives export status through a server-sent event stream and fetches the latest request
  after each event. If a ready export lacks a download link, it retries fetching the link on a short interval.
- When the user switches accounts or requests or leaves the page, pending refreshes and retries
  from the old stream cannot change the displayed request or error; an active stream still reconnects
  after a temporary connection failure.
- Classifier evaluation sets keep snapshots without author links while the set and source exist.
  The author’s account archive excludes these snapshots. After source deletion, exports that
  include the case show `[source deleted]` in place of its text. The platform runner can still
  use the frozen copy for 90 days. The background worker owns case retention. Its daily
  `evals-expire-cases` job removes expired
  cases in bounded batches, oldest first, along with their attempts and frozen labels.
  Personal history keeps pass, fail and error counts without retaining the case text.
- The download is a ZIP file containing CSV files for each data category:
  - `profile.csv` – username, display preferences, bio, privacy/processing settings, marketing consent, created date
  - `posts.csv` – all non-deleted posts created by the user
  - `media-uploads.csv` – the requesting user’s non-deleted audio and video grants, including pending and failed grants until cleanup. Fields are `id`, `content_type`, `content_length` (bytes), `status`, `created_at` (Unix milliseconds) and `transcript_segments` (timestamped speech and on-screen text, or empty). The archive excludes media bytes, storage keys and digests.
  - `follower-notes.csv` – the notes the user attached to shares and sends to followers that are
    still retained
  - `votes.csv` – all votes cast by the user
  - `emails.csv` – email addresses
  - `phones.csv` – phone numbers
  - `passkeys.csv` – passkey metadata, never private keys
  - `oauth-accounts.csv` – connected OAuth account metadata
  - `followed-rss-feeds.csv` – followed RSS feeds with source URLs and topic details
  - `followed-topics.csv` – followed topics with slugs and topic types
  - `entity-relations.csv` – the user's non-bookmark relations: topics they tagged themselves with and posts that mention them
  - `bookmarks.csv` – the user's bookmark relations, including their target types. A series bookmark uses a readable member as its target when one is available.
  - `consents.csv` – legal and cookie consent ledger records
  - `referral-attributions.csv` – referral click attributions
  - `copyright-*.csv` – the account's copyright records, with a conservative redaction rule (see
    [Copyright records](#copyright-records))
- The [Privacy Policy](../../../articles/privacy-policy.md) lists these files by category for users; update it whenever this list changes.
- Boolean fields in export CSVs use `true`/`false`; unset values remain empty.
- The download link expires.
- Users can request a new export at any time after the previous one has expired, failed, or is ready.
- Admins can request exports on behalf of any user. The account holder never sees those exports (see
  [Administrator-requested exports](#administrator-requested-exports)).

## Administrator-requested exports

An administrator can run an export for any account through the account's own data-request route, for
example to preserve records for legal process. That export is for the administrator, not the
account holder, so it stays invisible to them.

- Every read is scoped to the caller: `GET .../data-request`, the status stream (by `request_id` or
  latest), and the `download_url` it carries return only requests the caller made. The account
  holder gets `404` for an administrator's request, and the administrator keeps the requests they
  made.
- A suspended administrator cannot create, read or stream an export of another user's data (each
  route returns `403` with `ACCOUNT_SUSPENDED`). A suspended user keeps access to create, read and
  stream their own exports.
- No notification is sent. The ready email, which carries a seven-day download link, goes only to the
  subject for an export they requested themselves.
- An administrator's active export never blocks, or is revealed by a conflict on, the account
  holder's own request; the single-active-request limit applies per subject and requester.
- If the requester's account is later deleted, `requested_by_id` becomes `NULL` and no one can read
  the request through the API; the export still expires and is reclaimed like any other.
- There is no per-case policy switch. Hiding an administrator's export from its subject is the safe
  default for a legal-process hold; disclosing it to the user is a separate notice decision (see the
  [subpoena runbook](../../runbooks/copyright-notices.md)).

## Copyright records

The export carries the user's own copyright records, because the right to know covers them. The rule
is deliberately conservative: the export reveals nothing the user cannot already see in the app,
except the user's own submissions. The owner approves it after AI advisor review (not a legal determination).

- **Own filings, decrypted in full.** `copyright-notices-filed.csv` holds each notice the user filed
  while signed in: claimant name, contact, work description, statements, signature, and target
  references. `copyright-counter-notices.csv` holds the user's counter-notices with their name,
  address, telephone, consents, statements, and signature. `copyright-appeals.csv` holds their
  appeals with the stated reason. Only signed-in submissions made by the account are included; a
  record a moderator recorded on someone's behalf stays out of the moderator's own export.
- **The other side, as the participant sees it.** `copyright-cases.csv` lists each accepted case the
  user is a party to, as claimant or as poster of a targeted image, using the same projection the
  in-app participant view uses for a member: dates, target visibility and restriction state, the
  claimant's public profile, and the member timeline. It never contains the other party's legal
  name, address, email, phone, or signature, staff rationale, notes, AI guidance, raw email, or
  staff-only timeline events.
- **Repeat-infringer records about the user.** `copyright-repeat-infringer-incidents.csv` lists
  incident dates, whether each is operative, the linked notice id, and any staff disposition, with no
  claimant identity. `copyright-repeat-infringer-reviews.csv` lists decided account reviews with
  their outcome and dates. Rationales and open reviews are withheld.
- **Out of scope.** Claimants who only ever used email have no account, so those requests are
  handled manually by the owner: see
  [Data requests from email-only claimants](../../runbooks/copyright-notices.md#data-requests-from-email-only-claimants). EU and UK redress records, delivery and outbox rows (transport, not user records),
  and court or CCB filings are not exported; no signed-in court or CCB filing exists yet.
- **Erased accounts** have no copyright records: their claimant and submitter links are cleared, and
  the other party's case view loses the attribution.
- **Purged cases.** The [legal case purge](../moderation/COPYRIGHT-NOTICES.md#evidence-retention)
  deletes the case and its owned rows together when the purge transaction commits, so a purged
  case no longer appears in account copyright exports. An unrelated decryption failure still fails
  the export.

## Data Request Lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending: POST /api/v1/users/:idOrSlug/data-request
    pending --> processing: processing_started_at set
    pending --> failed: failed_at set
    processing --> ready: completed_at + s3_key set
    processing --> failed: failed_at set
    ready --> expired: expires_at elapses, s3_key cleared
    failed --> [*]
    expired --> [*]
```

Export request history is retained in operator-managed UUIDv7 ranges. There is no automatic
request-row sweep. The owner can retire a range only after every request in it has reached a
terminal state beyond the declared minimum and no download object or possible upload key remains.
The attempt-key ledger is pruned in bounded pages only after the request is terminal, its download
object reference is cleared, and the last possible upload is older than the export bucket's
configured storage lifecycle window.
An unresolved key prevents range retirement. Account deletion clears the subject and requester
links without giving the retained row any authority over the deleted account.
