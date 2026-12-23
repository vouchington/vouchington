# MCP tools

- Tool architecture: [MCP index](../../docs/overview/architecture/mcp/README.md).
- Curry each tool function with `currentUser` first. Extra curry arguments use
  `Tool<ToolArgs, ToolResult, [ExtraArg]>`, never `Omit<Tool, 'function'>` reconstruction.
- Import tools by direct path, never the barrel, and register them in `ALL_TOOLS` in [`registry/index.mts`](registry/index.mts).
- Search/discovery tools use the same viewer eligibility as their REST post-discovery twin,
  including topic recommendations only in recommendation-only lists. Keep output masking and private-field
  rules consistent across both surfaces.
- Search tools reuse the `search-system.mts` helpers.
- Paged search options (`read_posts(search)`, `discover_topics(search)`) build their REST query
  through `paged-search.mts` and parse it with `@services/search-params`, so limits and cursors
  match the REST twin. Leave `limit` without a schema `maximum`: the REST parser clamps it.
- A new list of related rows is bounded and paged, the way `read_topic(details)` pages children
  (`@services/topics/hierarchy`); `read_my_lists(items)` resolves a page's posts with
  `resolveReadableThreads`, not per item.
- Merge tools only when there are at least two options. A tool with one operation takes its arguments
  directly.
- After changing a tool's name, schema, description or result, run the
  [MCP QA steps](../../.agents/skills/vouchington-qa/references/mcp.md) with a real client.
- CRUD manage-my tools use `createManageEntityTool(config)`.
- When MCP tools or their REST twins change inputs/outputs, update checked-in contracts, tool
  schemas, fixtures, and the MCP catalog together, and test handler results and rejections against
  the declared schemas.
- Tools reading private fields or writing hydrate `BasicUser` through `requirePrivateToolUser()` and
  explicitly authorize before mutating services.
- Wrap member-authored or third-party text in a tool result with `wrapExternalContent()` before it
  reaches a model.
