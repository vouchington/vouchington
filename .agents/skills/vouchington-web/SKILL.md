---
name: vouchington-web
description: Voucha web UI rules - page shell, error display, viewer actions, forms, and browser test sweeps. Use when adding or changing a page, layout, mutation, or form under web/.
---

# Voucha web UI

Load `react-rules` (no-mistakes) and `ratchet-code:react-app-structure` first. This skill holds only Voucha-specific rules. Copy follows `voucha-brand`.

## Page shell

- The app layout owns `<main id="main-content">`, the content width and the left edge. A page never renders `<main>` and never adds `mx-auto max-w-*` wrappers.
- A page renders inside the shared header pattern: `Breadcrumbs` from `@/components/ui/breadcrumb` with `buildBreadcrumbsForPath`, then a page header such as `AdminPageHeader` for staff pages. The `web/app/(reports)` folder follows this pattern.

## Titles

- Every page sets a page-specific title through `metadata` or `generateMetadata`. Never leave the bare "Voucha".
- Gated pages (staff, owner) build the title only after the access check, so a 404 never shows a staff title.

## Errors

- Show API failures through the shared API error toast helper. It renders by error code from the translation catalog and keeps retry and wait details.
- Never write `toast.error('literal')` in a `catch` (ast-grep `web-no-literal-error-toast-in-catch`). Mutation catch blocks call `onError(err, { fallback })` instead.

## Viewer actions

- Render an action (Leave, Post, moderate) only when the API says the viewer can take it.
- Explain a blocked action (wait time, username required, plan) before the click, not after.
- Never offer an action the server will reject.

## Forms

- Check preconditions (username, pending or failed uploads, quota) before submit.
- A failed attachment blocks submit or warns. It is never dropped silently.
- A submit button never stays in a loading state behind a dialog.

## Signed out

- Signed-out renders make no requests to `/api/v1/my/*`.

## Copy

- No em-dashes. Counts next to nouns use plural selection.

## Browser tests

- A new or changed page is covered by the route sweep: no app console errors, one `main`, a page-specific title, and no horizontal overflow at 390px.
- When asserting a toast, use an auto-waiting `expect`, not a one-time read.
