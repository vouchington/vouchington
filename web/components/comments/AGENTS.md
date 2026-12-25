# Comments

- `hide` on a comment is not a list filter: `PostList` keeps comments the viewer hid.
- A submitted or edited comment gets its HTML from `previewMarkdown()`: a new comment's goes on its loaded copy, an edit's on the held change. Preview failures fall back to raw markdown.
- Metadata-row clicks collapse threads; the chevron Button is the accessible `aria-expanded` control. Navigable UserLink/TimeAgo Link children stop propagation. Never make the row a button containing interactive descendants.
- Sort uses Select, never inline New/Best buttons; SelectTrigger keeps `h-11 sm:h-9` (44px mobile).
- Comment author UserLinks use `userTabForPostType('comment')` only when author exists and is neither deleted nor anonymous; otherwise render spans.
