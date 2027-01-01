---
name: vouchington-qa
description: Walk Vouchington user flows in a live browser, local (https://localhost:$WORKER_PORT) or staging.voucha.ai (Basic Auth, OTP, Stripe test checkout, AWS logs), and QA the MCP servers with a real agent client. Use when asked to QA, verify a flow end to end, check staging, or check MCP tools as an agent sees them.
user-invocable: true
---

# Vouchington QA

Load `claude-in-chrome` when available. For local QA without it, use Playwright as described below.
Local stack startup: [vouchington-local-dev](../vouchington-local-dev/SKILL.md).
Never mix targets: local is `https://localhost:$WORKER_PORT` (`http` when `dev/certs/localhost.pem` and
`localhost-key.pem` are absent); staging is `https://staging.voucha.ai`. Never use a direct Next.js or ALB
origin; the Cloudflare Worker is the only browser entry.

## Scope and recording

For site-wide write QA, map the [route groups](../../../web/app) against the
[browser suites](../../../playwright/tests) before choosing flows. The three matrices below
cover only part of the site. Track account and privacy settings, households, messaging,
community membership and moderation, publishing, personal lists and landing pages, reports,
appeals and billing. Record which were exercised manually, covered by tests, or skipped and why.
Distinguish real writes from provider stubs and navigation checks.

Read the flow matrices instead of copying them: [user-flows](../../../docs/requirements/user-flows/README.md)
(Sources, Topics, Posts) and [signed-out actions](../../../docs/requirements/navigation/SIGNED_OUT_ACTIONS.md).
Persona coverage collapses by entity: Sources and Topics use Anon / RU / SA; Posts use Anon / RU / CM or CO / SA.
Record each cell as ✅ works, ❌ broken, ⚠️ rough edge, 📄 doc mismatch. Impossible persona cells are skipped
with a reason, not ❌.

In Claude in Chrome, open tabs with `tabs_context_mcp` then `tabs_create_mcp`. Never reuse tab IDs from a prior session.

File only independently verified ❌ product bugs through `ratchet-github:github-issue`; search first. Do not file
skipped cells, empty data, or 📄 unless the mismatch is itself a docs bug.

## Local

For parallel QA across worktrees on one host, stagger
`./dev/initialize web` runs. They share a resource lock. If setup reports a holder PID and no
`.initialized` marker, check `ps -p <PID>`. Older versions printed `PID unknown` in the
summary. For that historical message, use the PID from the earlier
`another worktree operation is running (PID …)` line. An unknown PID alone does not mean the lock is stale.

- Wait for a live holder. If the holder is gone or a valid lock has a missing owner file,
  first confirm no worktree or Git operation is running on the host. If the lock persists,
  run `./dev/unstick-locks` and retry initialization.
- For a malformed symlink target or regular file at the lock path, stop and investigate
  its origin. The cleanup helper leaves these in place. Never remove a possible live lock.

Once initialized, suites can run concurrently on their own Worker ports and disposable databases.

If Wrangler exits repeatedly with no error, rerun with `WRANGLER_LOG_LEVEL=error`.
For “Address already in use”, check the inspector too. After `source .env`, run
`lsof -nP -iTCP:"$INSPECTOR_PORT" -sTCP:LISTEN`. If another service owns that port,
leave it running. With the Playwright build and seeds in place, run
`INSPECTOR_PORT=0 ./ci/with-node-test-options pnpm exec playwright test --project=chromium <specs>`
to let Wrangler choose an inspector port. The `test:playwright` script sources `.env` again
and can replace the override.

`.env` sourced and the full stack running.

```bash
pnpm run login-as -- <email>                     # regular user
pnpm run login-as -- <email> --role moderator      # roles: administrator, moderator, developer, investor
pnpm run login-as -- qa-developer@voucha.ai --role developer
pnpm run login-as -- --all                       # all standard personas
pnpm run db:seed                                 # sources, topics, articles from seed/*.csv
pnpm run seed-source                             # deterministic source at /sources, no workers or network
```

`login-as` mints an OTP deep-link; load it, then click **Log in** on the prefilled step (focusing the tab does
not submit; no CAPTCHA locally). `/login` redirects signed-in users: sign out via the account menu before the
next persona, or use a fresh incognito window. Even on first use, `login-as` stores the address before
issuing the token, so validation skips the MX lookup. No public DNS or sandbox change is needed
for that check. No user is seeded
locally: `login-as` creates the account, so its id changes after `./dev/reset`; look users up by email, never
by a fixed id. `login-as` accounts also start with `username: null`, so `/admin/modlog` renders
`Unnamed user` for them. Every email code (sign-in, adding an email address, and the "Confirm it's you" step that guards
actions such as changing sign-in methods or creating an API key) is also printed to the backend tab as
`[local dev] email <purpose> code: <code>`; read it with `herdr pane read <backend pane> --source recent-unwrapped`.
Source submit plus crawl needs IO/CPU workers; prefer `seed-source`.

Test the new-account posting wait first. To reach the composer without waiting seven days, use
an aged fixture in the disposable worktree database. After sourcing `.env`, check that
`DATABASE_URL` names the database printed by `./dev/initialize web`. Run from the repo root,
then pass the printed email to `pnpm run login-as -- <email>` in a separate browser profile.

```bash
node --input-type=module -e "
import { createTestUserWithAge } from './backend/test-helpers/entities/users-direct.mts'
const user = await createTestUserWithAge(30 * 86400000)
console.log(user.email_address)
process.exit(0)"
```

Each round, try a brand-new account and a second language. Return 500 for a write, then drop the
network for another. Check for errors on the page, in toasts and inside any open window or dialog.
After each write, compare totals and lists as the author, another member and a signed-out visitor.
Follow each thing you create to its last state (accepted, declined, removed, expired, withdrawn), and
open the page its notice links to as the person who received it. Open lists past the first page.
Keep a second browser on the original screen while the first changes membership or resolves a
thread. Submit from the older screen and compare its recipients, status, counts and draft with
a fresh visit. For group messages, change membership while someone drafts and verify delivery
from the added member's browser. Check which actions remain available to owners and after archival.
Also sign out and switch accounts in the same tab to catch state carried over from the first user.

Sign in separately per browser. Reusing a saved session can revoke it. Accounts on one machine
share IP limits alongside account limits. A new session's first write (including `PATCH /api/v1/users/:id`) may get `403 BOT_CHALLENGE_REQUIRED`.
Wait for the retried `200` response after the web client retries before navigating away. If raw SQL
inserts give 404s, run the matching Bloom filter backfills at `/admin/queues` (`/admin/valkey` only
exposes 4 rebuild buttons: `url-blocklist`, `email-blocklist`, `embedding`, and `entity-cache`, each
behind `data-pw="valkey-confirm-dialog-confirm"`, not the 5 `bloom-filters-*` backfills).
When seeding fixtures directly, `insertTestTopicClaim` takes `claimantUserId` (not `userId`), and
`insertTestReviewDispute` requires an existing `post_review_topic_ratings` row (via
`insertTestPostReview`). `/article/*` legal and policy pages come from `articles/*.md`, which `pnpm run db:seed`
seeds locally; run it if they return 404. `GET /api/v1/my/user` does not exist
(`404`); inspect `GET /api/v1/my/contribution-status` instead, and update profile fields via
`PATCH /api/v1/users/:id`. Missing moderation provider keys can leave posts pending.

Use `--role administrator` for `/admin` or `--role moderator` for `/reports`. Both work with `--all`.
After **Log in**, run the printed `--code` command for a fresh six-digit code (changes every 30 seconds).
Use your own authenticator or passkey if already enrolled. `developer` reaches only `/admin/dynamic-config`.

Automated browsers: a `HeadlessChrome` user agent logs in with a 200 and then every request is anonymous. Open
the browser context with a normal one. Do not set it through `setExtraHTTPHeaders`: some requests, such as
those for `/admin`, then bounce to `/login`.

```js
// If Playwright reports a missing executable and Chrome is installed, use { channel: 'chrome' } here.
const launchOptions = {}
const probe = await chromium.launch(launchOptions)
const page = await probe.newPage()
const userAgent = await page.evaluate(() => navigator.userAgent.replace('HeadlessChrome', 'Chrome'))
await probe.close()
const context = await chromium.launchPersistentContext(profileDir, {
  ...launchOptions,
  userAgent,
  ignoreHTTPSErrors: true,
})
```

Give each persona its own `profileDir`, and close its context before the script exits. Session cookies rotate; a
run that exits first loses the new one, and the next run revokes the session.

Wait for `html[data-hydrated="true"]` after document navigation and for the control to be ready
before clicking. See the [hydration helpers](../../../playwright/helpers/hydration.mts).
For a broad [Playwright run](../../../docs/development/testing/playwright/README.md), stop the
dev servers with `./dev/stop-services --keep-valkey` first. Run related suites in batches.
If unrelated controls disappear, check the final URL for a login redirect. A saved sign-in
can expire during a long run. Rerun the affected specs in a small batch with the setup project
and compare with the original order before attributing a failure to the site.
For specs using `AUTH_STATE`, look for `/login?next=` or “Sign in or create account” in
`test-results/*/error-context.md`. Save the failing spec locations before rerunning, since
Playwright clears that output directory. A retry with `--no-deps` alone reuses the saved login.

Playwright builds Storybook into `web/storybook-static/`. Leave the output in place when
running `pnpm run dep-cruise:web`. The check follows source stories in `web/storybook/`
and skips the generated bundles. When extracting a component, run
`bash .github/workflows/static-code-analysis-story-coverage.sh` to catch missing stories.

To test edits during a slow save, hold the matching browser request, change the draft, then
release it with `route.continue()`. Check the write succeeded before judging the draft.
Try Cancel and anonymity controls while the request is pending. Compare the displayed choice
with the saved result as another member and a signed-out reader. For a collapsible form,
test both leaving it closed and reopening it to type before the response arrives.
Replaying the comment POST with `route.fetch()` can return `400 INVALID_CLIENT_INFO`.
For deliberate network failures, scope the expected toast and request failure to the test
as in [offline replies](../../../playwright/tests/posts/comment-offline.spec.mts). Keep
unrelated browser errors visible.

Test a lost reply separately from a rejected write. In local Playwright,
[`loseNextReply`](../../../playwright/helpers/lose-next-reply.mts) sends the PATCH and returns
a 504 to the browser only after the server reports success. The helper fails on a challenge.
For routes that challenge, use a handler that passes the challenge through and intercepts the retry.
Verify the stored value in a second session. As in the
[financial editors](../../../playwright/tests/my/financial-edit-retry.spec.mts), change the
retained draft back to its initial value and save. Check for a correcting write or an explicit
conflict, then reload both sessions. A form comparing against the value from before the timeout
can close without sending the correction. Repeat with a second field changed on retry. A 200 can cover
only the second field. For sharing changes, verify the original link as another member
after the owner restores the private setting and renames the item.

Before calling a write broken:

- Start waiting for the write's method and path before clicking. An optimistic Follow toggle
  can change before the request finishes. Reloading then can cancel the retry. Wait for the
  response after any `403` bot challenge and check its status before reloading. When a form
  opens another page, allow for navigation. In development the form can stay visible for five seconds.
- Check the author. Accounts made by `createTestUser*` skip the users Bloom filter and show as "Unknown user";
  sign up through the site when names matter.
- For a public edit or deletion, compare the still-open tab with a fresh signed-in visit. Recheck
  the signed-out page after [anonymous cache expiry](../../../docs/overview/architecture/reference-caching-strategy-client-side-personalization.md#cache-invalidation).
  A new browser profile can still receive the same cached public response.
- Open two editors as the owner. Restrict visibility or hide the author in one, then change only
  the title in the older editor. Check the second request for stale settings. Verify what an
  independent reader sees after each save and again after moderation approves the new version.
- Open the same field in two sessions. Change it in one, then try Save and any keyboard
  shortcut in the untouched editor. Verify the newer text as an independent reader, as in
  [profile edits](../../../playwright/tests/my/profile.spec.mts).
- When a form sends the whole selection, change different checkboxes in two sessions.
  In [notification settings](../../../playwright/tests/my/notification-settings.spec.mts),
  remove Monday in one and add Friday in the older session. If the stale save is rejected,
  review the refreshed selection and retry. Reload and check that Monday is off and Friday is on.
- Check the open tab before reloading. In local Playwright, even a signed-in reload can read
  cached post metrics after a comment deletion. Record the response, placeholder and tab count
  separately. Check the count again after publication invalidation. Keep cache clearing out
  of the regression test so it cannot mask a stale read.
- A notification DELETE returns 204 when queued. The local Playwright stack leaves the job
  pending. Check the bell and full inbox immediately, then verify persistence after the
  [notification worker](../../../backend/workers/notifications/processors.mts) processes the deletion.

### Volume

Run `./dev/initialize web`. The default S3 emulator needs no bucket names or AWS credentials.
Only with `LOCAL_S3=real`, configure the [development bucket names and credentials](../../../docs/development/local-env-vars.md)
in `~/voucha.env` before initialization.

From the initialized worktree root, seed a disposable database. Both commands load the worktree environment.
The volume seed refuses the shared `voucha` database and skips intermediate checkpoints without `pg_checkpoint`.

```bash
pnpm run db:seed && pnpm run explain:seed
```

The dev seed creates the copyright notice the volume seed needs. Expect about 100k posts, 20k users,
40k topics and 20k communities. Start `./dev/servers` if needed. With workers running, sign in as an enrolled
`administrator`, open `/admin/queues` and trigger all five `bloom-filters-*` backfills (posts, topics, users,
communities, RSS feed items). Wait for completion, then check that `/communities/seed-community-0` returns 200.
Raw SQL bypasses the entity cache, so new pages can return 404 until the filters are rebuilt.

Measure, per page and per persona, at 390 px and 1440 px: time to first byte, HTML bytes, DOM node count, page
height, horizontal overflow, console errors, and API time apart from page time. Local timings come from a
development build, so report them as upper bounds; bytes and node counts do not depend on the build. Also post
hostile content yourself: a title at and one past the limit, one unbroken long word, a long URL and a wide table.
Seeded rows that look broken (deleted authors, missing images, empty notifications) are seed artifacts, not bugs.

## MCP

To QA the MCP servers, or any change to a tool's name, schema, description or result, follow
[MCP QA](references/mcp.md). It needs a real agent client; a browser does not cover it.

## Staging

Default scope is `staging-unique`: edge Basic Auth, home/list smoke, email OTP, membership, gated create, AWS
log correlation. `scope=full` walks every matrix row the account can execute. Detect the account role from the
signed-in chrome and `GET /api/v1/my/contribution-status` before create or Stripe; one account cannot cover
CM/CO/SM/SA unless it holds the role.

**Credentials.** `source ~/voucha.env`; if it replaces `PATH`, restore a login `PATH` and `hash -r` before
`curl`, `aws`, `gh`, `python3`. Basic Auth order, fail closed, never print the password:
`VOUCHA_STAGING_BASIC_AUTH_CREDS` (`user:pass`), else `STAGING_USER` + `STAGING_PASS`
([staging Basic Auth](../../../docs/operations/cloudflare-worker-staging-auth.md)).

Use two isolated browser contexts with Basic Auth on both. The anonymous context never receives session
cookies; only the authenticated one signs in. To check personalized-data isolation, request the same URL in both
and confirm the authenticated response does not reuse anonymous cached HTML. Do not inject `Authorization: Basic`
via DevTools `extraHttpHeaders` (it reaches `challenges.cloudflare.com` and fails Turnstile with `600010`); use
origin-scoped auth (`https://user:pass@staging.voucha.ai/…`). Requests consume the identity rate limiter before
the 401 challenge; do not burst.

**Email OTP.** Follow [AUTH.md](../../../docs/requirements/security/AUTH.md). Use the operator's own staging test
inbox (the "Staging QA operator" section of the first-deploy checklist in private `vouchington-infra`, org access
required; pass as `<operator-email>`). The local CAPTCHA exemption does not apply; the login link still needs a
deliberate **Log in** click. Prefer the `/login?emailAddress=…&otp=…` deep link.

**Staging administrator.** Canonical migrations enroll the official operator’s “Staging QA”
authenticator when the staging migration task receives `QA_ADMIN_TOTP_SECRET`. Keep the same
32-character uppercase Base32 value in the protected local `~/voucha.env`. A missing value
leaves existing factors intact. Keep secrets and codes out of logs, screenshots and reports.

1. Check the staging origin and Basic Auth above. Turnstile defaults to approval on staging after
   a Valkey flush. A stored false still requires a real challenge in everyday Chrome. See the
   [Turnstile runbook](../../../docs/operations/staging-turnstile-always-approve.md).
2. Complete email verification with the seeded operator’s inbox. Stop if authorized mailbox access
   is unavailable. The authenticator cannot replace the email code.
3. At the authenticator prompt, capture the output of
   `pnpm --silent run staging-admin-code` privately and enter
   it immediately. Never pass the secret as an argument. A used code cannot be replayed.
4. Confirm the new session can open `/admin`. Enrollment alone does not upgrade an existing session.

**Stripe (test mode).** Check `/my/membership`; skip checkout if already Plus or Pro. Otherwise `/plans`, Plus
monthly, card `4242424242424242`, any future expiry, CVC, ZIP. Activation is `invoice.paid`, not
`checkout.session.completed`; poll `/my/membership` until `active` or `past_due`, confirm downvote counts show on
a post, then cancel at period end. No Stripe Identity or refunds; a decline card must not leave `incomplete`
blocking success. Plus unblocks `account_too_new` / just_joined create cells; finish Stripe before them (admin is
never gated).

**Logs.** Before flows, and after any 5xx, blank shell, unexpected toast or failed write, follow
[Deployed Error Investigation](../../../docs/operations/deployed-error-investigation.md) (alarms, log groups,
Logs Insights, DLQ sampling, Sentry fallback). Correlate by `x-request-id` / JSON `request_id`
([error handling](../../../docs/overview/architecture/error-handling.md)); never dump unbounded log pages. A
user-visible 5xx or silent failure with no CloudWatch line and no Sentry event is a missing log: do not edit
backend or web mid-QA; file it via `ratchet-github:github-issue` or follow up after the run. Expected 4xx stays
suppressed.

**Database reset.** No Vouchington workflow exists. Use the "Staging database reset" step of the first-deploy
checklist in private `vouchington-infra` (org access). It resets only the PostgreSQL `public` schema; wait for
service-count restoration and `/infra/ping` `200`/`pong`, then start a fresh authenticated browser context
(Valkey sessions are retained). Never substitute ad hoc AWS or SQL.
