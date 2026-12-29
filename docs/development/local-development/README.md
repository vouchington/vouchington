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

## Local S3

Run `./dev/initialize web` and `./dev/servers`. The aws-emulator tab provisions private
buckets for this worktree, even if you already have AWS keys and bucket names.
Use the Worker URL for uploads and export downloads. The browser needs only the
usual localhost certificate. The emulator survives application reloads.
**Stopping or losing the emulator discards all objects**, including uploaded images
and exports. Database records can outlive those files. Run `./dev/servers` to restore
a crashed tab and reconnect the services.

You can run `pnpm run db:seed` before launching servers. Initialization supplies
the local bucket names and pins the SDK to a closed loopback endpoint. Commands
without the service preload can import the storage modules but cannot use those
names against AWS. Backend tests supply their own emulator endpoint.

SES inbound and copyright evidence storage require `LOCAL_S3=real` and their own
buckets. Export email links in emulator mode open only on the machine running the
local Worker. If OpenAI moderation is configured, local images are sent to OpenAI
as inline image data because OpenAI cannot fetch a loopback URL.

To use real development buckets, run `./dev/stop-services`, set `LOCAL_S3=real` in
`~/voucha.env` with the [bucket names and credentials](../local-env-vars.md),
then rerun both setup commands. Use standard AWS credentials for the image Lambda.
To switch back, stop services, set `LOCAL_S3=emulator` in `~/voucha.env`, and rerun
`./dev/initialize web` and `./dev/servers`. Removing the setting can leave real mode
selected in your shell. Run `source .env` after reinitializing to update an existing
shell. Check the selected mode with `./dev/status`.
