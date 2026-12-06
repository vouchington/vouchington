# Dev Environment Reference

Source entrypoint: [dev/README.md](../../../dev/README.md)

Local worktree tooling, services, and troubleshooting. See [AGENTS.md](../../../dev/AGENTS.md) for
agent-specific rules and the [vouchington-local-dev skill](../../../.agents/skills/vouchington-local-dev/SKILL.md)
for agent-run full-site startup and browser validation.

## Development environment references

- <a id="oauth-provider-testing"></a>[OAuth Provider Testing](reference-oauth-provider-testing.md)
- <a id="stripe-local"></a>[Stripe locally](reference-stripe-local.md)

`pnpm run db:seed` loads the `seed/*.csv` topics for local development only. Invariant data (system
users, administrator, URL blacklist sources, communities, publisher-type topics) is seeded by
config-driven generators on every `db:migrate`, including in production.
