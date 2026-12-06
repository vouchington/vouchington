---
name: vouchington-web
description: Voucha web UI rules - page shell, gated titles, signed-out requests, and the browser route sweep. Use when adding or changing a page, layout, mutation, or form under web/.
---

# Voucha web UI

Load `react-rules` (no-mistakes), `ratchet-code:react-app-structure` and `ratchet-code:interface-feedback` first. This skill holds only Voucha-specific rules. Copy follows `voucha-brand`.

## Page shell

- A page renders inside the shared header pattern: `Breadcrumbs` from `@/components/ui/breadcrumb` with `buildBreadcrumbsForPath`, then a page header such as `AdminPageHeader` for staff pages. The `web/app/(reports)` folder follows this pattern.

## Titles

- Gated pages (staff, owner) build the title only after the access check, so a 404 never shows a staff title.

## Signed out

- Signed-out renders make no requests to `/api/v1/my/*`.

## Browser tests

- A new or changed page is covered by the route sweep: no app console errors, one `main`, a page-specific title, and no horizontal overflow at 390px.
