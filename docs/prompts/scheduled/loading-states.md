Review loading states and rendering strategy in `web/**`. Pick at most one concrete, bounded improvement that is safe to ship in one PR.

Unit: one route group under `web/app`.

- Never add a `loading.tsx`: it streams signed-out responses and commits HTTP 200 before a redirect
  or 404. A list-route page shows its skeleton as the fallback of its own `SessionSuspense` or
  `renderStreamedSection` boundary ([Dynamic Rendering](../../requirements/navigation/DYNAMIC-RENDERING.md)).
- Skeleton components need Storybook stories; add `data-pw` only for a real Playwright consumer ([test suite rule R10](../../development/tests.md#test-suite-rules)).
- Stacked async RSC children use `SequentialSuspense` or `SequentialAsideSuspense`, never sibling `<Suspense>` boundaries.
- Logged-out users get fully SSR'd pages. For signed-in viewers, await the shell and a single main entity such as a post or linked comment. Resolve every `notFound()` and redirect before the first boundary. Stream lists, including the page’s main list, and independent sections in separate async Server Components with their own session-gated boundaries and skeletons.
