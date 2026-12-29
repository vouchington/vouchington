# Native Client Strategy

Platform ownership table, framework rationale, and decision record for Vouchington's native clients.

## Ownership

Swift and .NET client source, native-only tooling, and their CI now live in
[`vouchington/vouchington-clients`](https://github.com/vouchington/vouchington-clients).
This repository publishes the API fixtures. Keep client commands and implementation links in the
clients repository.

## Client parity contract

[Client feature parity](../../requirements/client-feature-parity.json) is the shared contract for
what people can do in the web, Swift and .NET interfaces. See also
[Client Intent Parity](../../requirements/navigation/CLIENT-INTENT-PARITY.md) and the
[Native Parity Interactions checklist](../../checklists/native-parity-interactions.md).

- A route, endpoint, response type, or navigation catalog entry is not UI evidence. A rendered
  native status needs a real presentation path.
- Every native `full` claim needs an executable behavioral test, or an explicitly declared
  source-audit test. A source audit verifies UI wiring where framework-owned code cannot execute;
  it is not behavioral evidence.
- Native evidence paths are relative to the clients repository, which validates them. Web paths are
  relative to this repository. This repository does not assert that an external checkout has
  tracked files.
- A new or changed REST route, query parameter, or MCP tool parameter needs a parity decision
  before it ships. The producer lands first; client work is a dependent issue in the clients
  repository.
  If a client falls behind, open an issue in
  [vouchington/vouchington-clients](https://github.com/vouchington/vouchington-clients/issues).
  Check the source of every named client before closing the issue. Keep completed work in pull
  requests and request and response shapes in types and `api-fixtures/v1`.
- Copy and fixtures that a client has not adopted are marked `pending: true` in the
  native-consumer manifest and the fixture corpus, and are not repeated here.
- Lifecycle parity is executable through the scenario ids in
  [`api-fixtures/v1/lifecycle-scenarios.json`](../../../api-fixtures/v1/lifecycle-scenarios.json).

## Surfaces with no native screen

These are web-only, API-only, or browser-only by decision. A change to one needs no client issue.

- The public community directory at `/explore/communities` and the sidebar nudge cards.
- Admin eval sets, prompt comparison, and threshold calibration.
- Stuck refund resolution and membership history.
- Referral program validation management.
- External vote-weight multipliers, which a machine writes and no client shows.
- AI run status in the staff copyright queues.
- Device-bound browser sessions and OAuth consent. Native apps open the authorization URL in a
  browser.

## Rules for every client

- **Paging:** continue while `has_next_page` is true, even after a short or empty page. A cursor
  works only with the query, sort, and range that produced it. See
  [Cross-Surface Cursor Pagination](./pagination.md).
- **Capped counts:** show a capped or minimum count as "N+" from translated copy. Never add or
  compare such counts, and never sum the counts of separate pages.
- **Errors:** choose the text from the error code, not from the server's message. Do not retry an
  unchanged request that a limit refused.
- **Bot challenges:** after a server-directed challenge, retry the unchanged request once. Do not
  answer a second challenge, and do not resend a mutation whose outcome is unknown.
- **Names:** show a username, title, or hostname, never a raw ID. When an account has no username,
  say it was deleted only if the response says so.
- **Anonymous authors:** only administrators and the author may learn who wrote an anonymous post.
  Appeals, warnings, and moderation history can return null account, case, and report IDs to other
  viewers, so accept null and show an anonymous label.
- **Accepted work is not finished work:** a queued AI review, topic merge, feed import, or deletion
  answers before it is done. Follow the exact run or operation it returned, and never send the
  request again to learn the outcome. When it returns neither, as RSS feed deletion does, do not
  poll the item to track progress. A client timeout or a missing run is not a failure.
- **Fresh authentication:** a proof works once, for one action, on the device and session that
  asked for it. On `MFA_REAUTH_REQUIRED`, prompt again and keep what the person typed. If the
  connection drops while an API key is being created, say that a key may exist and read the list
  again.
- **Review what was seen:** send back the opaque `review_version` when approving or rejecting a
  community post. If the post changed, reload it and ask the moderator to look again.
- **Dynamic config:** after `DYNAMIC_CONFIG_SAVED_NOT_APPLIED` the value is saved. Read the
  namespace again; do not save again.
- **Playback position:** use one in-memory session ID per player, and raise `sequence` before
  queueing each report, so a late report cannot undo a newer one.
- **Private notes:** staff text sent as `private_note` is hidden from the author. Label the field
  that way.

## Contents

- <a id="spending-category-management"></a>[Spending category management](reference-native-clients-spending-category-management.md)
- <a id="android--swift-firmly-held"></a>[Android → Swift (firmly held)](reference-native-clients-spending-category-management.md#android--swift-firmly-held)
- <a id="windows--net-maui-lightly-held-reopenable"></a>[Windows → .NET MAUI (lightly held; reopenable)](reference-native-clients-spending-category-management.md#windows--net-maui-lightly-held-reopenable)
- <a id="current-footprint"></a>[Current Footprint](https://github.com/vouchington/vouchington-clients/blob/main/docs/overview/architecture/reference-native-clients-current-footprint.md)
- <a id="app-attest-vs-turnstile-webview-apple-platforms"></a>[App Attest vs. Turnstile WebView (Apple platforms)](https://github.com/vouchington/vouchington-clients/blob/main/docs/overview/architecture/reference-native-clients-current-footprint.md)
