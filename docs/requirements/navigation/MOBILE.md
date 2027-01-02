# Mobile Responsiveness

## Supported Viewports

- Minimum: 320px

## Rules

### No Horizontal Scroll

Every page must have no horizontal scrollbar at any supported viewport width.
Feed and list filter bars must wrap cleanly at 375px and below; use natural-width dropdown triggers
for feed title/category controls so the combined search input remains usable. A view toggle beside
the filters fills the column `FilterBar` reserves for it. Feed splits are a visible row of links that
scrolls sideways inside its own box.

Every control in a filter row has the same height, `FILTER_CONTROL_HEIGHT`: 44px on phones and 36px
from `sm` up. A row with a search field is one form on one line: the field, the filters, then the
search button last. Nothing applies until the search button or Enter, so a control inside it changes
the address through `useFilterForm`, never by itself. Two or more filters share one Filters menu,
with a count of those that differ from their default; a single filter shows in the row from `sm` up
and moves into the menu on phones. The view toggle is not a filter: it stays outside the form and
applies at once. Filters with no search field beside them also apply at once and have no button. An
on/off filter is a `FilterCheckbox`, not a bare checkbox. A search hint that does not fit ends in an
ellipsis.

A few views of one page that each have their own address, such as the kinds of saved items or pending
and verified claims, are `LinkTabs`: links in one bordered row, the current one filled. Use it instead
of a group of buttons or underlined links. From `sm` up it is as tall as a filter control; on phones
each link is 44px tall and the row scrolls sideways inside its own box.

### Touch Targets

Interactive elements must meet WCAG 2.5.5 minimum touch target size:

- Minimum 44px height and width for tappable elements
- Use `min-h-11 min-w-11` (44px) or `size-11` for elements that may fall below this threshold
- For shared buttons, prefer `Button` sizes `touch`, `touchSm`, or `touchIcon` when a control is visible on mobile. These variants keep 44px mobile targets and return to compact desktop sizing at `sm`.
- Signed-out action links that look like icon buttons or compact chips still count as action controls; preserve the 44px target even when the icon itself remains visually small.

### Aside Sidebars

Aside sidebar visibility on mobile depends on the page type:

**Non-infinite scroll pages** (settings, plans, detail pages, etc.): aside is always visible and
flows below the main content on mobile. Use CSS column stacking — `flex-col lg:flex-row` on the
container, `w-full lg:w-[334px]` on the aside. The toggle button also opens the aside as a
right-side Sheet drawer for quick access without scrolling.

**Infinite scroll pages** (feed, listings, etc.): the inline aside is hidden on mobile
(`hidden lg:block`). The toggle button opens the aside content as a right-side Sheet drawer.

**Toggle button on mobile**: at all viewports below 1024px, the toggle button (and `Cmd/Ctrl+\`
keyboard shortcut) opens a right-side Sheet drawer regardless of page type. On desktop (≥ 1024px),
it collapses/expands the inline aside column. On routes with no aside, `AsideDrawer` does not
render (returns `null`), so neither the toggle button nor the Sheet drawer appears; `Cmd/Ctrl+\`
is a no-op in practice on those routes.

**Pages with no aside**: the aside column does not render, so main content fills the full container
width and is horizontally centered via `mx-auto`.

**Floating toggle**: the toggle button takes no layout space. `AsideDrawer` renders it in a
zero-height wrapper, absolutely positioned at the top-right edge of the content column, so a
page's first element starts at the top of the column with no empty strip above it. The wrapper is
sticky at every viewport (`top-14` below `sm`, `top-16` from `sm`, matching where the aside column
starts), so users can collapse or open the aside after scrolling. The aside column's sticky offset
is the same `top-16`, so its gap below the navbar is identical unstuck and stuck. The button lives
outside the `<aside>`, so it stays visible and keyboard-focusable when the collapsed aside is
`inert` and `overflow-clip`. While the desktop aside is open, the button sits just left of the
aside (offset by the 334px aside width). It keeps a 44px hit target, its tooltip, and the
`Cmd/Ctrl+\` shortcut. Because it covers the top-right corner, a page header whose title,
description or right-aligned action (such as "Add News Source" or "Create community") can reach that
corner reserves `pr-12`, with or without actions. A new page header does the same. The route sweep
fails when the toggle covers text or a control, or takes layout height.

These behaviors are encapsulated in `AsideColumn` and `AsideDrawer` components. Do not apply aside
visibility classes directly in page layouts.

## CSS-First Responsive Design

All layout changes between desktop and mobile must use Tailwind responsive classes.

- No conditional rendering by screen size (`{isMobile ? <A/> : <B/>}` is banned)
- No duplicate component trees hidden/shown with `hidden`/`block` — use CSS reordering instead
- Approved patterns: `flex-col md:flex-row`, `order-first md:order-none`, `hidden lg:block` (asides only), `grid-cols-1 md:grid-cols-2`

## Viewport Resize Stability

Dragging the browser between 320px and 1920px must produce a correct layout at every width.

- No horizontal overflow at any width
- No layout breaks when resizing
- No hydration mismatches caused by viewport-dependent rendering
- Components must not mount/unmount on resize

## Profile Section on Mobile

On mobile landing pages, the profile header (Activity pills, Community pills) must not consume the entire above-fold area. Use collapsible sections or move secondary info below the hero content so the landing page content is visible without scrolling.

## Form Mobile Optimization

- Submit and cancel buttons: `w-full sm:w-auto` so they span full-width on mobile
- Button container with multiple buttons: `flex-col sm:flex-row` for stacked layout on mobile
- Icon action buttons (move up/down, delete): `min-h-11 min-w-11` for 44px touch targets
- Text inputs: use `text-base` (16px) to prevent iOS auto-zoom on focus
