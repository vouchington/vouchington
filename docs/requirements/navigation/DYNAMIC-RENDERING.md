# Dynamic Rendering

For logged-out users, all components should be rendered server-side with no streaming.
For signed-in viewers, await the shell and a single main entity such as a post or linked comment. Resolve every `notFound()` and redirect before the first boundary. Stream lists, including the page’s main list, and independent sections in separate async Server Components with their own Suspense boundaries and skeletons.

## Key Principles

- **Type safety**: Never pass `T | Promise<T>` to `use()` - always `Promise<T>`
- **Flight boundary size**: Only data passed from a Server Component into a `'use client'` module is
  serialized into the Flight payload. Project API responses to the smallest client view model; do
  not introduce Context merely to hide props because the Provider input is serialized too.
- **Server-first data**: Prefer server composition and existing cached server helpers when data does
  not require client-side interaction. Use a deeply placed, minimal Context only for state genuinely
  shared across an interactive client subtree.
- **Streaming**: Prefer async Server Components for display-only sections. Resolve translations
  and locale on the server. Use a Client Component with `use()` when interactive state needs
  the pending result. Keep static content outside its imports and pass it as children.
- Auth-only social proof modules should short-circuit to `null` for logged-out viewers, then fetch and stream their own data when `getCurrentUser()` returns a user.
- Auth-only social proof modules should short-circuit to `null` when the payload is missing or is exact and empty. A zero topic-follower total with a continuation cursor is incomplete; keep the section visible so users can continue through the results.
- Auth-only and admin-only **client** components mounted from a public shell should be lazy-loaded with `next/dynamic` so the public bundle does not pull in hidden client code. This includes shell-level islands like authenticated navbar controls and sidebar sections. Do not use `next/dynamic` on server components — they never ship JS to the browser, so `dynamic()` provides no bundle benefit. Use `SessionSuspense` or `renderStreamedSection` (below) for deferred server component rendering.
- RSS item detail is a query-param modal pattern, not a standalone public route: preserve the current pathname and use `rss_item=<uuid>` (UUIDv7 id). A list that holds the article opens it and steps to the next or previous one in the browser with `history.pushState`, without rendering the page again. A URL opened directly, or a list without article text, loads the article on the server. Previous/next navigation follows the visible list, which excludes collapsed story members and hidden RSS items.
- Do not add a `loading.tsx`. Its fallback is flushed to every viewer, which commits HTTP 200
  before a page below it can redirect or answer 404. A skeleton is the fallback of our own boundary
  inside the page, around the list or section, after redirects, `notFound()` and the main entity.
- That boundary exists only for a viewer with a session, so a signed-out response waits for its
  sections. Use `SessionSuspense` (`@/components/shared/session-suspense`) for a server section, or
  `renderStreamedSection` (`@/components/shared/stream-section`) for a section fed by one request.
  Do not put a bare `<Suspense>` above an async Server Component a signed-out visitor can reach.
- A section the page can do without catches and reports its own read, while the main content keeps
  failing the page. With `renderOptionalSection` (`@/components/shared/stream-section`) a signed-in
  viewer gets an inline error and a signed-out response, which has no boundary to hold a failure,
  leaves the section out. The community roster and topic sources sidebars show the inline error to
  every viewer.
- Use `SequentialSuspense` (`@/components/sequential-suspense`) for jank-free stacking of multiple async RSC children. Prefer `SequentialAsideSuspense` for aside columns.
