# Web

- Load skills: `voucha-brand`, `react-app-structure`, `react-rules`, `http-api-design`.
- Product contracts: [requirements index](../docs/requirements/README.md). Never commit screenshots.
- Browser config uses the runtime public bootstrap (`IMAGE_ORIGIN` pattern).
- The Cloudflare Worker owns cache lifetimes. On eligible signed-out cache fills, the web proxy
  sends only `Cache-Control: public` with no lifetime.
- Telemetry observes the UI as it is. It never adds an API request, database query, or UI state of its own.
- Push custom analytics events only after the shared cookie-consent gate passes; `pushEvent` does
  not check consent.
- Never display raw `topic.name` for RSS-feed topics: stored names contain identity URLs. UI uses
  `getTopicDisplayName(topic, t, { feedType? })`/`getTopicDisplayTitle(topic)`; SEO title/JSON-LD use
  the URL-stripped, kind-free `getTopicDisplayTitle`. Identity/input surfaces (autocomplete keys,
  settings defaults, merge confirmation) keep raw names.

## Rendering and routing

- [Client freshness](../docs/requirements/navigation/CLIENT-FRESHNESS.md) — Request data on user
  action, navigation, server push, or the tab becoming visible, never because time passed.
  Unread notifications are the only standing poll. Countdowns and “time ago” labels make no requests.
- Apply a user’s setting immediately and notify other tabs through a local event.
- Prefer an existing stream for one async result the user requested. Poll only while the wait is
  on screen, with an attempt cap or deadline. Stop on result or view exit. When a provider
  redirects back (Stripe Checkout), confirm on return.
- Database lists server-render page one and support cursor continuation.
- `CommentTree` is the reference for projecting records before Flight; `PostList` owns browser
  pagination.
- Entity-scoped admin pages live under entity routes (`/topics/create`), not `/admin/**`, and gate
  with `requireAdmin()`.
- Rendering modes: [Dynamic Rendering](../docs/requirements/navigation/DYNAMIC-RENDERING.md).
  Stack async RSC children with `SequentialSuspense`/`SequentialAsideSuspense`.
  `<ScrollToTop />` owns forward-navigation scroll.

## Identifiers

- Slug routes keep the entity's UUID fallback; never remove it.
- Add to `web-id-route-segment-allowlist.mts` only for an entity with no unique natural key, and
  label its pages from facts.

## Navigation

- Cmd+K shortcuts derive from `NAV_INTENTS`; pages without a sidebar entry go in
  `SUPPLEMENTAL_PAGE_SHORTCUTS`.
- `/my/<entity>/<listType>` bookmark pages render in place, not redirect.

## Forms, auth, and errors

- Mutations call client API helpers, never inline `'use server'` proxies.
- Failures go through `onError(err, { fallback })`, successes through `onSuccess(message)`; branch
  on precondition codes first. A non-mutation interaction that can fail calls `onError` only.
- `skipSentry` is only for expected plain-`Error` outcomes (client validation, a cancelled WebAuthn
  prompt), never to hide a real failure.
- Vouchington exception to ask-before-submit: a precondition the user can fix now (missing username,
  unverified email) opens an action modal after submit; one they cannot shows an `<Alert>` above the
  form. Username recovery may retry the submission; verified-email recovery never replays it.
- Server components call `getCurrentUser()` (null only for 401); client components use `useAuth()`.
- Signed-out action CTAs link to `/login?next=...`. Contribution-gated create pages render
  `<ContributionGatedCta>` instead of the form.
- Settings add forms render inline with no Cancel button; single-field autocomplete forms submit on
  selection.

## Components and tests

- Production source uses `data-pw`; `data-testid` is only for Storybook play markers and Vitest
  stubs.
- List and search pages compose filters with `ListFilters`.
- Components reading browser storage at render time need hydration-safe handling.
- Playwright specs assert visible strings literally: renaming a label, `data-pw` value, or intent
  URL means updating `playwright/tests/`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
