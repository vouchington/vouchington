# Top Bar

## Home Button

- If logged out, goes to `/`
- If logged in, goes to your feed `/feed/news`

## Search Input

- `CMD + K` - opens the search
- Clicking search opens the search dialog

## Keyboard Shortcuts

All global keyboard shortcuts:

- `⌘K` / `Ctrl+K` — open search
- `⌘/` / `Ctrl+/` — toggle sidebar
- `⌘.` / `Ctrl+.` — open settings (signed-in users only)
- `?` — open keyboard shortcuts help dialog (when not in an input)

## Command Input

- Supports searching for topics and posts, with a preference to topics
- Supports finding pages in the Sidebar (e.g. going to Sources)
- Supports finding settings pages

### Search Filtering

- **Comments are excluded** from search results — only top-level post types appear
- **Post type filter chips** appear above results: All, Discussions, Reviews, Experiences
- Selecting a filter passes `post_types` to the search API to narrow results
- Filter resets when the search dialog closes

### Search Tabs

Tabs filter results by entity type: All, Topics, Communities, Posts, News, Domains, Pages.

- **All**: shows results from all entity types (Topics, Communities, Posts, News, Domains) plus matching Page shortcuts
- **Topics / Communities / Posts / News / Domains**: shows only that entity type; Pages shortcuts are hidden
- **Pages**: shows only matching Page shortcuts (static navigation links); no API calls are made

For authenticated users, results within each group are sorted so followed or saved items appear first.

## Related

- [docs/overview/architecture/search.md](../../overview/architecture/search.md)
