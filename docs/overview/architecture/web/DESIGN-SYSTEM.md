# Vouchington Design System

Interactive design-system, component, autocomplete, shell, and entity permutations live in
Storybook; open `/storybook/` on the local web app. Only trusted `main` builds are hosted, behind
shared Basic Auth. Pull requests get build and browser validation but no hosted preview, because a
preview would run contributor-controlled JavaScript after a reviewer enters the shared credentials.

## Brand Identity

**Vouchington** = trust through transparency. Real people vouching for things they know — reviews, experiences, and recommendations grounded in lived experience. The UI should feel credible, legible, and purposeful.

**Design principles:**

- **Trust-first.** The interface earns confidence through clarity and restraint. Nothing flashy; everything intentional.
- **Signal, not noise.** Accents are warm gold — small, intentional, never overwhelming. Gold is reserved for CTA buttons and focus rings. Text links and inline accents stay neutral for readability.
- **Density.** Information is tightly organized. Spacing is compact and consistent. No wasted space.
- **Precision over playfulness.** Clean edges, tight radii, restrained animation. Credibility is conveyed through calm.
- **Connectedness.** Subtle borders and dividers link content nodes — vouches that connect people to knowledge.

## Margins

Every left and right margin is 16px (`4` on the Tailwind scale), so edges line up.

- **Page edge:** `<main>` and the navbar own `px-4`. The root layout wraps every page in `ContentContainer`, so a page adds no outer padding or width cap of its own.
- **Between columns:** the gap between the content and the aside is the same 16px as the page edge.
- **Wide windows:** content stops growing at 1440px and is centered, so the left and right page margins stay equal. Until then, up to a 1728px window with the sidebar open, they also equal the aside gap. Past it they are wider than the gap; a wider column would make lines too long to read.
- **Inside a card, section, dialog or table cell:** 16px at the sides. A small box inside another may use 12px (`p-3`).
- **One box, one inset:** do not put a card inside a card or dialog just to hold its main text. The text then starts further in than the title above it. An outer card whose children bring their own padding takes `p-0`.
- **Forms and long text** may stop at a narrower `max-w-*`, but start at the page's left edge. Settings pages are the exception and are centered.
- The standalone `@name` landing pages have no app shell and keep their own spacing.

- **Links and buttons** without a border keep their own padding, which is the area to click. One that stands on its own line takes the same negative margin (`-ml-2 px-2`), so its text lines up.

Three checks keep this true:

- The `web-box-padding` lint rule rejects side padding above 16px in `web/`.
- `readMarginViolations` measures the rendered page edges, the aside gap, each block stacked down the page and the padding that nested boxes add up to. The route sweep runs it on every page it opens, at 320px, 1280px and 1760px, and the accessibility suite runs it on the pages an administrator opens. Lint cannot see doubled padding, and the 1760px window shows a column that stops growing too early or a narrower block centered inside it.
- `playwright/tests/layout/margins.spec.mts` measures more window widths on `/news`, the article dialog and the sidebar footer. Other dialogs are checked by lint only.

## What NOT to Do

- No gradients in the app shell
- No `rounded-xl` or `rounded-2xl` on functional elements
- No side padding above 16px inside components (see [Margins](#margins))
- No `text-3xl` or larger inside the app shell
- No `shadow-md` on cards in dark mode
- No raw gray — all neutrals have the 230 hue (blue-space tint)
