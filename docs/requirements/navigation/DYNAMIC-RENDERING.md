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
- Auth-only and admin-only **client** components mounted from a public shell should be lazy-loaded with `next/dynamic` so the public bundle does not pull in hidden client code. This includes shell-level islands like authenticated navbar controls and sidebar sections. Do not use `next/dynamic` on server components — they never ship JS to the browser, so `dynamic()` provides no bundle benefit. Use `<Suspense>` for deferred server component rendering.
- RSS item detail is a query-param modal pattern, not a standalone public route: preserve the current pathname, use `rss_item=<uuid>` (UUIDv7 id), and pass a bounded visible-list window through `rss_item_nav` for previous/next navigation. The visible window excludes collapsed story members and hidden RSS items.
- Use `loading.tsx` at the route segment level to show a skeleton while pages resolve. Only add `loading.tsx` to list-route segments whose pages and all descendants never call `notFound()` or `redirect()` — a `loading.tsx` at any ancestor commits HTTP 200 (streaming) before those can fire. Wrap the skeleton in `<PageWithAside>`, passing `aside={AsideSkeleton}` when the resolved page has an aside (omit when it does not).
- Use `SequentialSuspense` (`@/components/sequential-suspense`) for jank-free stacking of multiple async RSC children. Prefer `SequentialAsideSuspense` for aside columns.
