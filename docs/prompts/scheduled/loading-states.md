Review loading states and rendering strategy in `web/**`. Pick at most one concrete, bounded improvement that is safe to ship in one PR.

Unit: one route group under `web/app`.

- Every list-route group whose pages and sub-routes never call `notFound()` or `redirect()` needs a `loading.tsx` skeleton. Never add one to a segment or ancestor whose descendants call them: streaming commits HTTP 200 first.
- Skeleton components need Storybook stories; add `data-pw` only for a real Playwright consumer ([test suite rule R10](../../development/tests.md#test-suite-rules)).
- Stacked async RSC children use `SequentialSuspense` or `SequentialAsideSuspense`, never sibling `<Suspense>` boundaries.
- Logged-out users get fully SSR'd pages. For signed-in viewers, await the shell and a single main entity such as a post or linked comment. Resolve every `notFound()` and redirect before the first boundary. Stream lists, including the page’s main list, and independent sections in separate async Server Components with their own Suspense boundaries and skeletons.
