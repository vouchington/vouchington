# MCP Tools

Tools registered in `backend/mcp/registry/` are the callable primitives exposed to server-side
agents and MCP clients. Native agents connect to the user MCP server over OAuth. The tool list,
schemas, hints, plans and parameters are code and generated artifacts; this page records why the
surface is shaped this way.

- [Generated tool catalog](catalog.md)
- [Generated MCP catalog](../../../../api-fixtures/v1/mcp.json)
- [Agents that use these tools](../../../../backend/agents/AGENTS.md)

## Audience

A tool declares at most one `meta.audience`. With no audience, the tool is internal-only:
server-side agents can call it, and no external MCP server lists it.

Each audience has its own server so a grant to one audience cannot expose tools from another.
Member actions, community moderation, brand claims, and staff operations cross different trust
boundaries. Authentication rules vary by audience. The authoritative server fields
and credential rules live in [`config.mts`](../../../../backend/services/mcp-tools/config.mts).

## Input schemas

A tool keeps one strict schema that validates every call. `tools/list` publishes a client-safe form
of it, because model APIs refuse a schema with `oneOf`, `anyOf` or `allOf` at its root, and
clients cope in different ways: some drop the tool, and some flatten the schema and lose which arguments
belong to which option. The published form is one root object. Each alternative under `arguments`
is titled with the options that take it.

The published form accepts some calls the strict one refuses, such as one option with another
option's arguments. The server still refuses those calls.

A tool with a single operation takes its arguments directly. The `{option, arguments}` envelope is
only for tools with at least two options.

## Suspended callers

The suspension check runs on every request because access-token validation and refresh do not look
at suspension, and a new authorization still rejects a suspended user.

## Per-call audit

An agent's actions on an account must be answerable. Every MCP server writes to
`mcp_call_audit_events` for each authenticated call, including calls rejected after
authentication. Unauthenticated requests write no rows. If the initial audit write fails, the
server returns 503 before the call runs. Follow-up records for tool errors and tool rate limits
are best effort. A failed follow-up write leaves the response unchanged.

## Plan gating

Native agents use the same user audience over OAuth, so the same plan gate applies: every mutating
tool on the user audience requires a paid plan, and a Free member's in-app agent gets the read tools
only. There is no native exception. Consent always applies.

Direct messages require exact private-data grants; umbrella scopes exclude them. Reads remain
available for Free and suspended members; writes require Plus and an active account. AI chat
transcripts remain outside this grant.

## Community moderator actions

Exact community-moderation grants keep moderator capabilities out of umbrella-granted apps.
Post locks, ban-evasion confirmation, and moderator notes share the existing moderator write
tools because their scope, plan, and conservative hints agree. Each option retains its REST
permissions: locking checks post visibility and the caller's community role; note access permits
moderation staff or moderators of any community before applying the note's own community rules;
ban-evasion confirmation remains staff-only. This avoids making MCP moderation stricter than REST.

## Brand topic claims

An agent never awards ownership. Ownership follows domain proof or staff review, the same as the
topic-claim REST routes.

## Delegated authority

REST supplies first-party authority; MCP receives verified delegated credential authority. Public
relations retain ordinary scope policy. Effectively private post work also requires the exact
`post-relations.owned-private:write` grant and matching credential ownership of the candidate and
effective root.

## Generated Artifacts

Run `pnpm run mcp:catalog` from the repository root after adding or modifying tools;
`pnpm run mcp:catalog -- --check` and the
[live registry contract check](../../../../ci/check-live-mcp-catalog.mjs) gate the committed
artifacts in CI.

## Date-time compatibility

MCP date-time validation shares one acceptance contract with native clients so tool results cannot
pass the server boundary and fail only in an app. Leap-second handling checks possible placement;
it does not verify that IERS announced an insertion, predict future insertions, or authorize
generating unannounced leap-second timestamps.

## Entity references

A reference the caller cannot see resolves the same way as a reference that names nothing.

### Followed lists

`read_my_lists` with the `feed` option starts with the same signed-in discovery query as
`GET /api/v1/lists/feed`. MCP then checks each thread root as a signed-out reader, just as
the `items` option does. For example, a follower can see a followers-only post in the REST
feed while MCP omits both the list entry and its post from the response. The cursor still
advances past that entry. Follow `page_info` even when `results` is empty.
