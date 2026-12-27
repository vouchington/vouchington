# User Settings

## Landing pages

The item picker pages through profile links, public reviews, and active referral links by type.
Profile links keep the owner's chosen order; reviews and referral links run newest first. Older
content requires loading more candidates. Saved
items remain available for editing through the page detail even when their candidate page has not
been loaded. The picker has no search.

Lowering the configurable item cap leaves saved content visible; a replacement must fit the
current cap.

## Identity

- `username` - allow the user to select a username. Cannot select a used username, or one that
  reads as Vouchington staff (`admin`, `ad-min`, `admin1`, `mods`, `voucha-team`); `admin-jane` is
  allowed. Seeded platform accounts are exempt.
- `user_display_name_sources` - allows the user to use a display name from one of their connected accounts, e.g. their facebook name, twitter handle, or their Vouchington username
- `profile_image_id` - allow the user to add or remove their profile avatar
- `user_profile_image_source` - allows the user to select the source of their avatar image, e.g. their facebook profile image, twitter profile image, or their Vouchington profile image.

Facebook, X, GitHub, and LinkedIn use the same server-begun broker contract on web, Swift, and .NET when the
corresponding advertised client-mode capability is enabled. Web completes with a path-scoped
HttpOnly cookie. Native clients persist the in-flight flow and proof verifier in secure storage,
resume after a cold launch, and reject a custom-scheme token that lacks the proof verifier.
Authentication and connection use the same broker state machine but retain distinct ownership
rules.

Allow users to add or remove email addresses. Each email address must be verified before being added. OAuth-only users may legitimately start with no email addresses; the empty state says `No email addresses yet` and supports adding and verifying the first address. That first verified address becomes primary.

Web, Swift, and .NET expose the same email-address management and inline recovery flow. When an
action returns `EMAIL_VERIFICATION_REQUIRED`, preserve drafts or roll back optimistic state, open
the native add-and-verify flow, then show `Email verified. Try your action again.` Do not
automatically replay the interrupted action.

One identity account must be used (e.g. Facebook/X/GitHub/etc. or an email address).

Allow users to view and revoke active auth sessions on `/my/identity`, including the current device and all devices.

Web lets a user link or disconnect a Bluesky account from `/my/identity` through the AT Protocol
OAuth redirect flow. Swift and .NET render the same account-linking state and actions in native
settings, launch authorization in the system browser, and finish through a one-time app handoff.
The native handoff binds the authenticated user, a purpose-bound completion token, and an
app-retained SHA-256 proof verifier; an intercepted custom-scheme token is insufficient by itself.
A linked account appears on the user's public profile with the handle Bluesky verified, and links by
DID so a later handle change cannot point it at someone else. Without a verified handle it stays off
the profile.
Bluesky account linking is distinct from the ActivityPub opt-in.

"Let people on other servers follow me" on `/my/identity` is off by default and shows the person's
`@username@domain` address. It needs a username to turn on, never to turn off. New public posts are
sent to followers' servers; turning it off asks those servers to delete the profile and its posts.
The setting is behind the `fediverse` flag. See [federation](../../overview/architecture/fediverse-federation.md).

## Data Display Rules

- **No UUIDs**: Internal IDs (e.g. household ID) must not be shown to users.
- **Number formatting**: Strip trailing zeros from decimal displays (e.g. show `2¢` not `2.0000¢`)

## Financial Workflows

These signed-in workflows must use dedicated UI at their canonical routes. A generic profile or
settings page does not satisfy the route.

### Cards

- `/my/cards` lists, creates, edits, and removes the member's cards.
- Card selection searches card topics and displays names instead of internal IDs.
- Editors support opened, closed, and sign-up-bonus dates, a non-negative credit limit,
  authorized-user state with an eligible parent card, and an optional note.
- Disabling authorized-user state clears the parent-card relationship. Removal requires
  confirmation. Failed mutations preserve the draft or row.

### Household

- `/my/household` is a dedicated management surface on web, Swift, and .NET. The clients consume the
  same household and membership API fixtures documented by the
  [client feature parity contract](../client-feature-parity.json).
- Household MCP access uses separate exact read and write grants. Read options expose the member's
  households, memberships, and individual ID; Plus write options create or delete a household and
  change its memberships under the same authority as REST.
- A user may intentionally own multiple households, such as while managing parents' or
  grandparents' accounts. Backend authorization remains scoped to each household. Clients request
  `access=owned&limit=1` and manage only the most recently updated owned household; additional owned
  households remain valid and accessible through the API but are omitted from this client surface.
- Every household in which the user is only a member remains visible as a separate read-only
  section. A member-only household never becomes manageable. If the user has no owned household,
  the create action remains available even when read-only households are present, but only after a
  successful list response confirms that no owned household exists. Starting a new list request
  disables creation until that request succeeds; a failed initial load or refresh never enables it.
- Member-only households use an independent `access=member` cursor traversal. Memberships also
  paginate independently per household. A failed preview batch fails that list page and retry
  reloads the page. A missing preview or failed membership continuation affects only its own
  section and retries independently. Stale list and membership responses must not replace newer state.
- Member identity displays as `@username`, or exactly `Household member` when no username exists.
  Internal UUIDs and UUID prefixes are never rendered. Relationships render only when nonblank.
  A stored relationship is limited by the household membership contract.
- Member removal is owner-only and requires confirmation. The confirmed row disappears
  optimistically. Duplicate requests for the same membership are suppressed, removals for different
  memberships may remain in flight together, and a failure restores the row at its original clamped
  index without introducing a duplicate.
- On web, owners can invite an existing user by username, review pending invitations, and revoke
  them. Invitees can accept or decline from the same household page. Acceptance adds the invitee
  with the relationship chosen by the inviter. An invitation notification opens this page.
- Pending invitations identify the invitee or inviter by username. Received invitations also
  identify the household owner by username when the inviter differs from the owner. A missing
  username displays as `A Vouchington member`; household identifiers never appear in invitation rows.
  Invitation loads and retries remain independent of household and membership loads. Failed
  actions preserve the row.
- Relationship editing, ownership transfer, household deletion, and member self-removal remain
  outside the current scope.

#### Member financial access

Owning a household gives no access to a member's financial data. A member with their own account
decides whether the owner may see and change their financial profile and add
approved cards or rewards statuses from experiences. Only the member can allow it, or take it back,
which applies at once. Adding or re-adding a membership grants nothing by itself; access already
allowed in another household of the same owner still counts.

- The member's row in a shared household says whether the owner has access and holds the control.
  The owner's member list shows the same state without a control. Other members see neither.
- Consent is to the owner. When a member shares several households with the same owner, allowing or
  removing access in one of them counts for all, and every one shows the same state.
- A refused owner gets the same answer whether or not a profile exists.
- A suspended member can still remove access.
- People without an account of their own have no control here; their profiles are not reachable
  through household ownership.
- Every query that reaches another person's financial data takes its condition from
  [`financial-access.mts`](../../../backend/services/individuals-households/financial-access.mts).
  An ast-grep rule rejects a separate ownership test in a file that names a financial table. It
  does not see a test and a query kept in different files.

### Spending Categories

- `/my/spending-categories` lists, creates, edits, and removes personal and household spending
  categories through an owner-scoped cursor list. Household entries shared with a non-owner remain
  visible but are read-only; the API exposes that capability as `can_manage`.
- Category search accepts spending-category topics only.
- Amount is non-negative. Frequency is monthly or annual. Note is optional.
- Spending-category visibility remains a separate privacy preference.

### Reward Statuses and Point Values

- `/my/rewards-program-statuses` manages loyalty statuses. Search accepts
  `rewards_program_status` topics only. Since and until dates are optional, and since cannot be
  later than until. Creating a status selects only the topic; dates are added or cleared through
  an update. Repeating the same status topic is allowed.
- `/my/rewards-program-point-valuations` manages currency-aware personal point values. Search
  accepts rewards programs only. Value follows the
  [scale-six point-valuation contract](../../overview/architecture/monetary-values.md#public-types),
  and note is optional.
- Both workflows use owner-scoped cursor pagination. The point-valuation API reads and writes
  `{ amount, currency, scale: 6 }`; clients parse human input exactly and format values for the
  selected currency without forced trailing zeroes. See the
  [cross-surface pagination contract](../../overview/architecture/pagination.md).
- Web, Swift, and .NET display hydrated names, confirm removal, preserve drafts after failure, and
  continue from opaque cursors without dropping optimistic local changes. Removal is optimistic
  after confirmation and restores the row at its original clamped index if the request fails.
  Duplicate in-flight mutations for the same row are suppressed while different rows may update
  concurrently.

## Profile

- `markdown` aka About - allow users to create an about me section. Note that this will be public.

Allow users to add links to their profile:

- These can be URLs w/ names and images or social media links (Facebook/X/etc.).
- If these are social media links, only a handle is required.
- Allow users to reorder their links on their profile
