---
name: vouchington-web
description: Voucha web UI rules - server rendering, request batching, page shell, gated titles, signed-out requests, and the browser route sweep. Use when adding or changing a page, layout, mutation, or form under web/.
---

# Voucha web UI

Load `react-rules` (no-mistakes), `ratchet-code:react-app-structure` and `ratchet-code:interface-feedback` first. This skill holds only Voucha-specific rules. Copy follows `voucha-brand`.

## Page shell

- A page renders inside the shared header pattern: `Breadcrumbs` from `@/components/ui/breadcrumb` with `buildBreadcrumbsForPath`, then a page header such as `AdminPageHeader` for staff pages. The `web/app/(reports)` folder follows this pattern.
- Long words wrap by default in plain text. An item in a flex or grid row that shows a name, URL or other user text still needs `wrap-anywhere` or `min-w-0`, or it widens the page on a phone.

## Titles

- Gated pages (staff, owner) build the title only after the access check, so a 404 never shows a staff title.

## Signed out

- Signed-out renders make no requests to `/api/v1/my/*`.

## Rendering and requests

- Follow [Dynamic Rendering](../../../docs/requirements/navigation/DYNAMIC-RENDERING.md). Use server translations and locale for display-only content. Keep interactive controls small and load signed-in tools and closed dialogs only when needed.
- Project fields at runtime before passing props to client components. TypeScript picks leave the full object in Flight. Check first-page and continuation data separately.
- Use list response maps for row controls. In a complete sparse bookmark map a missing relation means false. Reserve an unknown state for an unavailable map.
- Batch related reads by page. Start independent requests together after access checks. Parallel per-row requests still cost one call per row.
- Poll only for visible, mounted consumers. Share in-flight reads and refresh on resume.

## Browser tests

- For changed data flows, count browser requests separately from server API calls. Check hydration, pagination, same-pattern navigation and idle tabs. Follow the [RSS bookmark test](../../../playwright/tests/news/rss-feed-bookmark-batching.spec.mts) for per-row request assertions.
- For boundary changes compare production initial JavaScript and Flight bytes on the same route, locale and viewer state. Check first interaction after deferring code.

- A new or changed page is covered by the route sweep: no app console errors, one `main`, a page-specific title, and no horizontal overflow at 320px (1280px at 400% zoom).
