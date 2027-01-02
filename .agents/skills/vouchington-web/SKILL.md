---
name: vouchington-web
description: Vouchington web UI rules - server rendering, request batching, page shell, gated titles, signed-out requests, keyboard focus, overlapping saves, phone fields, layout shift, and the browser route sweep. Use when adding or changing a page, layout, list, dialog, menu, mutation, or form under web/.
---

# Vouchington web UI

Load `react-rules` (no-mistakes), `ratchet-code:react-app-structure` and `ratchet-code:interface-feedback` first. This skill holds only Vouchington-specific rules. Copy follows `voucha-brand`.

## Page shell

- Every page shows exactly one breadcrumb trail, then a page header such as `AdminPageHeader` for staff pages. The route sweep fails a page without one, unless `PAGES_WITHOUT_BREADCRUMBS` in `playwright/helpers/route-sweep/breadcrumb-trail.mts` gives a reason. When no layout or shared header already renders one, use `PathBreadcrumbs` from `@/components/shared/path-breadcrumbs` with the page title, and `parents` for the pages in between. Use `Breadcrumbs` with `buildBreadcrumbsForPath` only when the trail needs another section, as in `web/app/admin/dynamic-config/page.tsx`, or another last path.
- Long words wrap by default in plain text. An item in a flex or grid row that shows a name, URL or other user text still needs `wrap-anywhere` or `min-w-0`, or it widens the page on a phone.
- Side margins are 16px everywhere: page edge, aside gap, and inside cards, dialogs and table cells. The root layout adds the page margin and the 1440px cap, so a page adds neither. See [Margins](../../../docs/overview/architecture/web/DESIGN-SYSTEM.md#margins).

## Titles

- Gated pages (staff, owner) build the title only after the access check, so a 404 never shows a staff title.

## Signed out

- Signed-out renders make no requests to `/api/v1/my/*`.

## Copy per route

- A page loads only the strings listed for its route in `localization/catalog/routes.json`. After a component starts using a string, or moves to another page, run `node static-code-analysis/i18n-extract/route-selector-map.mts --write`. Unit tests load every string, so they pass while the real page shows no text, for example an error toast that never appears.

## Rendering and requests

- Follow [Dynamic Rendering](../../../docs/requirements/navigation/DYNAMIC-RENDERING.md). Use server translations and locale for display-only content. Keep interactive controls small and load signed-in tools and closed dialogs only when needed.
- Project fields at runtime before passing props to client components. TypeScript picks leave the full object in Flight. Check first-page and continuation data separately.
- Use list response maps for row controls. In a complete sparse bookmark map a missing relation means false. Reserve an unknown state for an unavailable map.
- Batch related reads by page. Start independent requests together after access checks. Parallel per-row requests still cost one call per row.
- Poll only for visible, mounted consumers. Share in-flight reads and refresh on resume.

## Keyboard focus

When a pressed button disappears or is disabled, the browser drops the focus to the page and the next Tab starts at the top. For each action, say where the focus goes, then check it with the keyboard only.

- A row or section that swaps a button for an edit form or a confirmation uses `useRowFocus` from `@vouchington/react-focus`. Its README lists the `data-focus-*` attributes. A list also passes the row being removed, so the focus moves to the next row or the empty message. Lint finds this only for `useState` toggles, so check a form opened through a reducer or a prop yourself.
- A list whose rows are only removed, and which already holds the id of the row being removed, uses `useRemovalFocus`. When a row can stay but lose its buttons, or offers Reconcile after an unknown result, run each action through `useActionFocus`, with `fallbackAction: 'reconcile'` when it offers Reconcile. Lists of saved, followed or muted things use `RelationPages` with a `RelationRow` per row, which do this already. When the list disappears with its last row, render `ListEnd` in its place. Lint checks lists that use `useQueryScopedRemovals`.
- In a moderation queue, `useModerationQueueHotkeys` moves the focus on when an item goes. Give each item `data-moderation-queue-key`, also when it has no shortcuts.
- Keep list keys stable. A key that includes `updated_at` replaces the row after a save and loses the focus.
- Dialogs opened by code return the focus through the shared `Dialog`, `AlertDialog` and `Sheet`. This also works when the dialog focuses a field of its own.
- When a dialog opener button becomes disabled while loading before `<DialogContent>` mounts, the browser moves focus to `document.body` so `useReturnFocus` captures `null`. Capture `document.activeElement` in an `openerRef` before disabling, and restore focus via `<DialogContent onCloseAutoFocus={...}>` (calling `event.preventDefault()` when restoring).
- A dialog opened from a dropdown item uses `useMenuDialog`. The item is gone once the menu closes, so the shared dialogs cannot return to it; this returns the focus to the menu's button.
- A button that is only disabled while its request runs needs no code: after a keyboard press, `BusyButtonFocus` in the app shell returns the focus once the button is enabled again. This includes a select or menu whose button is disabled by the choice.
- Lock a form's fields while its save runs, with `<fieldset disabled={isSaving} className='min-w-0'>`; a text input may use `readOnly={isSaving}`, and a message composer that clears only the text it sent may stay editable (ignore the rule and say so). The `web-form-locks-fields-while-saving` ast-grep rule reports unlocked fields in a `<form onSubmit>` whose button shows the save; it cannot see fields or submit buttons rendered by a child component, so check those forms by hand.
- A Load more or Retry button in `InfiniteScroll` or `PaginatedListFooter` needs no code either: when it disappears, the focus moves to the end of the list. Wrap a Load more button of your own in `ListContinuation` (lint checks this). For another button that is replaced by new content, put `focusIfLost` on that content, with `tabIndex={-1}` if it is not already focusable.
- Tabs without a dropdown use `MenubarAction`. A panel that holds buttons, links or fields is a `Popover`, not a menu.
- A row of badges or labels wraps (`flex-wrap`); it does not scroll sideways. A container that must scroll either always holds a link or button, or takes `tabIndex={0}` and a name, as `TableScrollRegion` does. Otherwise a keyboard user cannot reach the hidden part.
- Inside a list item, group fields with `<fieldset aria-label>`. A labelled `<section>` is a landmark, and a second item repeats it under the same name.
- In a unit test, wait for the focus itself: `await waitFor(() => expect(row).toHaveFocus())`. The row leaves the page before the hook moves the focus, so waiting for the row and then reading the focus fails now and then.

## Overlapping saves

A user can start a second row before the first row's request finishes.

- Either disable every row while one request runs (`disabled={deletingId !== null}`), or track each row with `useLoadingIds` and use `loadingIds.has(row.id)`. One id cannot track two rows: the second start unlocks the first row, and the first finish clears the second. The `web-row-request-tracks-each-row` ast-grep rule reports `disabled={deletingId === row.id}`; it finds running ids by name (`deletingId`, `savingKey`, `actionSlug`), so check by hand an id with another name, such as `sendingModmail`, and one compared in a child component or a reducer.
- When rows can overlap, test it: start two, finish the second, and expect the first to stay disabled.

## Phones

- Field text is at least 16px on phones, or iPhones zoom the page in when the field is tapped. The shared fields do this; set another size from a breakpoint up, such as `md:text-xs` (lint checks this).

## Layout while loading

Content that has painted must not move when more HTML arrives or the page hydrates.

- Never put an empty Suspense fallback around visible controls. Reserve the real size, or render them without a boundary.
- Reserve the width of a column that streams in later, such as the aside.
- Resolve state that changes the shell, such as the sidebar section, on the server. Correcting it after hydration moves everything below it.
- Keep viewport values such as `isMobile` out of shared context. A context change during hydration makes React delete and rebuild server HTML it has not hydrated yet. Read them in the component that needs them.
- `TimeAgo` gets narrower when the page hydrates. Reserve its width (`w-28`) in a row that can wrap.
- Animate opening only after the reader toggles something, never on first paint.
- A right-aligned row stays invisible until its last item is parsed, as the navbar does. Otherwise its first item paints at the edge and jumps.
- `expectStableLayout` misses shifts under 0.01. For a small control, also assert its position.

## Browser tests

- For changed data flows, count browser requests separately from server API calls. Check hydration, pagination, same-pattern navigation and idle tabs. Follow the [RSS bookmark test](../../../playwright/tests/news/rss-feed-bookmark-batching.spec.mts) for per-row request assertions.
- For boundary changes compare production initial JavaScript and Flight bytes on the same route, locale and viewer state. Check first interaction after deferring code.

- A new or changed page is covered by the route sweep: no app console errors, one `main`, a page-specific title, and no horizontal overflow at 320px (1280px at 400% zoom).
- The sweep also fails a page whose tabs sit above the title, whose aside toggle takes layout height or covers text or a control, whose dividers meet with nothing between them, whose search field sits beside a control of another height (filters follow [No Horizontal Scroll](../../../docs/requirements/navigation/MOBILE.md)), whose side margins are uneven or not 16px, or which offers a choice group with one enabled option. A header that can reach the top-right corner reserves `pr-12`.
- axe checks pages in both themes. CI fails when a new page has no check: give it a path, a seeded record or a reason in `playwright/helpers/route-sweep/a11y-coverage.mts`.
