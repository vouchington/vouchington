# Signed-out User Action Buttons

This document is the authoritative policy for which action buttons are visible to signed-out (anonymous) users and what happens when they interact with them.

## Policy

The Web Search header shows **Vouch for a link** to everyone. Signed-out visitors follow a
`buildLoginHref` link with the vote intent and return to the same query and scope. Signed-in
members open a dialog and can undo the vouch or visit Vouched links.

**Vote and follow buttons are always visible** — they serve as signup CTAs. Clicking them when signed out navigates to `/login?next=<current-path>&intent=<action>` via a `<Link>` anchor (not `router.push`, not a modal). This matches the no-auth-context pattern in `web/AGENTS.md` and preserves the user’s return path after login.

**Hide and Save buttons are never rendered for signed-out users** — these are personal feed preferences that are meaningless without an account. Gate at the call site: `{isLoggedIn && <HideButton … />}` and `{isLoggedIn && <SaveButton … />}`.

**The topic actions aside is visible to all users.** The RSS feed link is always an external RSS link. Mute renders as a login-redirect link (`/login?next=<path>&intent=mute`) when signed out. “Claim this topic” takes signed-out users to `/login?next=/topic-claims/<slug>`. After sign-in, they return to `/topic-claims/<slug>` for that topic. The Contribute links (Write a Review / Share an Experience / Start a Discussion) go to `/login?next=<create page with topic_id>` when signed out, so signing in opens the right form with the topic selected.

**Block/mute on other surfaces** remain signed-in only (those components are not rendered for signed-out users at their call sites).

**Report button is never rendered for signed-out users** — reporting requires an authenticated identity to prevent anonymous abuse and to enable idempotency. Gate at the call site: `{isLoggedIn && <ReportInlineButton … />}` and guard `ReportMenuItem` with `currentUserId` before rendering the item.

## Action × Entity matrix

| Entity                  | Vote (signed-out)                       | Vote (signed-in)                                                | Follow (signed-out)                        | Follow (signed-in)      | Save (signed-out) | Save (signed-in) | Hide (signed-out) | Hide (signed-in) | Edit / Delete (signed-out)   |
| ----------------------- | --------------------------------------- | --------------------------------------------------------------- | ------------------------------------------ | ----------------------- | ----------------- | ---------------- | ----------------- | ---------------- | ---------------------------- |
| Post                    | Sign In → `/login?next=...&intent=vote` | semantic choices + counts (down count hidden for non-paid/anon) | n/a                                        | n/a                     | **NOT rendered**  | save/unsave      | **NOT rendered**  | hide/unhide      | **NOT rendered** (auth-only) |
| Comment                 | Sign In → `/login?next=...&intent=vote` | semantic choices + counts (down count hidden for non-paid/anon) | n/a                                        | n/a                     | **NOT rendered**  | save/unsave      | n/a               | n/a              | **NOT rendered** (auth-only) |
| Topic                   | Sign In → `/login?next=...&intent=vote` | semantic choices + counts                                       | "Follow" → `/login?next=...&intent=follow` | Follow/Following toggle | n/a               | n/a              | n/a               | n/a              | n/a                          |
| User                    | n/a _(user tags are signed-in only)_    | n/a                                                             | "Follow" → `/login?next=...&intent=follow` | Follow/Following toggle | n/a               | n/a              | n/a               | n/a              | n/a                          |
| RSS feed (source topic) | Sign In → `/login?next=...&intent=vote` | semantic choices + counts                                       | "Follow" → `/login?next=...&intent=follow` | Follow/Following toggle | n/a               | n/a              | n/a               | n/a              | n/a                          |
| RSS feed item (news)    | Sign In → `/login?next=...&intent=vote` | semantic choices + counts                                       | n/a _(no follow)_                          | n/a                     | **NOT rendered**  | save/unsave      | **NOT rendered**  | hide/unhide      | n/a                          |
| Domain                  | Sign In → `/login?next=...&intent=vote` | semantic choices + counts                                       | n/a                                        | n/a                     | n/a               | n/a              | n/a               | n/a              | n/a                          |
| Link (web search)       | Sign In → `/login?next=...&intent=vote` | Vouch on/off + count                                            | n/a                                        | n/a                     | n/a               | n/a              | n/a               | n/a              | n/a                          |
| Tag (post tag widget)   | Sign In → `/login?next=...&intent=vote` | Confirm/Dispute + counts                                        | n/a                                        | n/a                     | n/a               | n/a              | n/a               | n/a              | n/a                          |
