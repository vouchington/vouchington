# Navigation

Navigation is intent based: sidebar and top-bar destinations belong to an intent, a group, and an
item, and routes resolve to the intent they serve. The vocabulary, taxonomy and route resolution
live in the web navigation code and are shared with native clients through the
[Client Intent Parity](CLIENT-INTENT-PARITY.md) contract.

## Page sections

Every page under `web/app` has one section or is explicitly marked as having none, so that the
sidebar a visitor sees follows from the page they are on, not from which paths someone remembered to
list. The one mapping is
[`route-sections.ts`](../../../web/lib/navigation/intents/route-sections.ts); its test fails on a
page without an entry, on an entry without a page, and on a sidebar link that opens another section.

- A path covers itself and every page under it, matched on whole segments; the longest one wins.
- A sidebar link belongs to one section.
- A section that depends on data is listed there with the function that resolves it, and the server
  resolves it before it renders the sidebar.
- A section that needs an account is not forced on a public page: signed-out visitors keep the default
  sidebar there. The section's `requiresAuth` decides, so no page list is kept for this.
