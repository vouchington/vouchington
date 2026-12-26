# Top Bar

## Home Button

- If logged out, goes to `/`
- If logged in, goes to your feed `/feed/news`

## Search Input

- `CMD + K` - opens the search
- Clicking search opens the search dialog

## Keyboard Shortcuts

`web/lib/keyboard-shortcuts.ts` holds the list that the help dialog shows. Keys that only work in
moderation queues are in `web/lib/moderation-queue-shortcuts.ts`. `?` opens the dialog, and so does a
button in the search dialog.

- Shortcuts without Ctrl, Cmd or Alt, including `?`, do nothing while someone types.
- The help dialog has a switch that turns off every letter and symbol shortcut in the current
  browser. Speech input can press single keys by accident, so WCAG 2.1.4 requires it. Arrow keys stay
  on, because WCAG 2.1.4 covers only letters, numbers, punctuation and symbols. The search dialog's
  button still opens the help dialog when the others are off.
- A save shortcut acts on the item that has the focus, or on the page's own item when the focus is
  in no item. It never falls back from a focused item to another one.

## Command Input

- Supports searching for topics and posts, with a preference to topics
- Supports finding pages in the Sidebar (e.g. going to Sources)
- Supports finding settings pages

### Search Filtering

- Paste a complete HTTP or HTTPS article URL to find matching news and posts in All, News and Posts. Tracking parameters, fragments and known redirects match the same article. Only visible results appear. Unknown addresses return no news or posts. Topics, sources, domains, communities, people and lists still use the original search text, whether or not the address is known. Search never saves, crawls or fetches the address. Mixed text and URLs use ordinary text search.

- **Comments are excluded** from search results — only top-level post types appear
- **Post type filter chips** appear above results: All, Discussions, Reviews, Experiences
- Selecting a filter passes `post_types` to the search API to narrow results
- Filter resets when the search dialog closes

### Search Tabs

Tabs filter results by entity type: All, Topics, Communities, People, Sources, Lists, Posts, News, Domains, Pages.

- **All**: shows results from all entity types (Topics, Communities, People, Sources, Lists, Posts, News, Domains) plus matching Page shortcuts
- **Topics / Communities / People / Sources / Lists / Posts / News / Domains**: shows only that entity type; Pages shortcuts are hidden
- **People**: matches the start of a username, with or without `@`. Only a signed-in viewer sees this tab and these results, as with `GET /api/v1/users?q=`. It leaves out suspended accounts and anyone the viewer blocked or muted.
- **Sources**: news sources, channels and podcasts that are enabled and discoverable. A signed-in viewer does not see sources of a publisher type they muted. A source and its topic share a page, so All shows the source and leaves out that topic.
- **Lists**: public lists whose name contains the query, when the query has letters or digits that the name index can use. `...`, `ab` or `c++` alone find nothing. The closest name comes first, then the newest list. Unlisted lists never appear. It leaves out lists of suspended owners and of anyone the viewer blocked or muted.
- **Pages**: shows only matching Page shortcuts (static navigation links); no API calls are made

For authenticated users, results within a group are sorted so followed or saved items appear first. People, Sources and Lists are not: People are sorted by username, Sources by how well the text matches, and Lists as described above.

## Related

- [docs/overview/architecture/search.md](../../overview/architecture/search.md)
