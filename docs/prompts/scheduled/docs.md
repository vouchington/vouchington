Find at most one concrete, bounded documentation improvement that is safe to ship in one PR. Start from a domain index, broken-link report, or known behavior change; if no candidate qualifies, make no repository changes and report why.

Unit: one domain folder under `docs/`.

Load `documentation` and follow [instruction placement](../../AGENTS.md). Focus: `docs/**` content, links, diagrams, and code cross-references. Agent-instruction contradictions (`AGENTS.md`, skills) belong to [agent-skill-docs.md](agent-skill-docs.md).

- One owner per fact and leaf inventory; link new pages from their domain README.
- Verify commands and Mermaid nodes, edges, and directions against source; run `pnpm run lint:links` (link existence does not prove bidirectional coverage).
- Keep [native client guidance](../../overview/architecture/native-clients.md#client-parity-contract) current. Track open gaps in [client issues](https://github.com/vouchington/vouchington-clients/issues) and verify adoption in each affected client before treating a gap as resolved.
