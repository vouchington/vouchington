# Schema Snapshot

The [generator](../../../../backend/data-stores/psql/schema-snapshot/generate.mts) writes a committed
PostgreSQL schema snapshot from `pg_catalog`/`information_schema` introspection. The
[runtime JSON catalog](../../../../backend/data-stores/psql/schema-snapshot/schema.json) stays in its
backend package beside the [no-mistakes catalog](#no-mistakes-catalog); the
[generated Markdown index](../../../generated/postgresql/schema-snapshot/README.md) and table/reference
pages live under `docs/generated/postgresql/schema-snapshot/`. The snapshot
exists because the backend schema is assembled from migrations, config-driven definitions, and
views and `pg_dump`/`psql \d` output is unusable as a diffable artifact: it enumerates every
partition child individually (24+ partitioned parents × many children) and is not byte-stable across
runs. `db:snapshot:check` fails CI when the live schema no longer matches the committed snapshot, so
every DDL-affecting change must regenerate and commit the snapshot alongside it.

## Update Flow

- Push the migration, config-driven SQL, or view change to an open same-repository PR. Its head
  must contain the current base branch tip, including for a stacked PR.
- Request generation by commenting `/postgresql-snapshot-update` on the PR, running
  `pnpm run db:snapshot:update` from its pushed head, running
  `pnpm run db:snapshot:update -- --pr <number>` for an explicit PR, or manually dispatching
  `postgresql-snapshot-update.yml` from `main` with `pr_number`. With no number, the command infers
  the current branch's open pull request in the repository `gh repo view` resolves. The command only
  dispatches CI; it does not read or change the worktree database.
- The workflow migrates a fresh PostgreSQL 18 service from the exact PR head and commits only
  `schema.json`, `no-mistakes-catalog.json`, and generated Markdown files to that head. An
  unchanged snapshot creates no commit. The artifact format is those three whitelisted artifact paths
  (`schema.json`, `no-mistakes-catalog.json`, `markdown/**`); the publisher requires all of them and
  maps each to its separate repository owner. Fetch the publisher commit before
  further local work or rebasing.
- Ordinary PR CI then migrates its own fresh database and checks the committed snapshot and
  catalog with `generate.mts --check`. Local `pnpm run db:snapshot:check` continues to check the configured
  worktree database after clean migration.

**PG18 parity matters.** `pg_get_constraintdef`, `pg_get_indexdef`, `pg_get_viewdef`, and
`pg_get_functiondef` deparse output can shift wording across major PostgreSQL versions, and the
no-mistakes catalog carries the same deparsed text. Generate the committed snapshot and catalog against the digest-pinned PostgreSQL 18 image in
`tests-postgres-schema.yml`; the workflow reads the candidate PR's image pin, so an image update
and its generated extension versions move together.

## no-mistakes Catalog

The `postgres-conflict-ordering`, `postgres-lock-ordering`, and `postgres-key-column-types` rules
read `backend/data-stores/psql/schema-snapshot/no-mistakes-catalog.json` through `schemaCatalogPath`.
The ordering rules are configured in the [SQL analysis skip fragment](../../../../.no-mistakes/rules/sql-analysis-skips.yml).
`postgres-key-column-types` is configured in the [general policy](../../../../.no-mistakes/rules/policies.yml).

`no-mistakes` owns the catalog format and its generator. The catalog and `schema.json` describe one
database for two readers and are generated, written, and compared together. Backend images omit the
catalog through [`.dockerignore`](../../../../.dockerignore). The compiled runtime does not stage `schema.json`.

- **Generation.** `generate.mts` calls the `no-mistakes` N-API `generatePostgresCatalog` with
  `connectionEnv: 'DATABASE_URL'`, `schema: 'public'`, `coverage: 'complete'`, and a fixed
  `currentDatabase` (the generator's `--current-database` option). It spawns `psql`, so `psql` must be
  on `PATH`; the CI runners already provide it.
- **Fixed `currentDatabase`.** The catalog records the database name that application SQL treats as
  local when a reference is database-qualified. App SQL never qualifies a reference, so the name
  changes no finding. It is fixed to the canonical application database name (`voucha`) so a
  per-worktree database (`voucha-<hash>`), CI's `postgres` database, and the publisher's database all
  produce identical bytes.
- **Regeneration and freshness.** The `/postgresql-snapshot-update` flow above regenerates and commits
  it. `generate.mts --check`, which `db:snapshot:check` and `tests-postgres-schema.yml` run, compares
  `schema.json`, the Markdown, and the catalog, and reports every stale file in one error. There is no
  catalog-only CI step; a migration that changes an index, constraint, column, or function body moves
  both JSON files.
- **Formatting.** The catalog passes through the same oxfmt `format()` call as `schema.json` before it is
  written or compared, so `oxfmt --check` accepts it and no ignore entry exists. Regenerate it only
  through `generate.mts` or `/postgresql-snapshot-update`: a raw `no-mistakes postgres catalog`
  write has different whitespace and `--check` reports it stale.
- **Release bumps.** A `no-mistakes` release can change the generated catalog. Dependabot's grouped
  update PR then fails `generate.mts --check` until it receives `/postgresql-snapshot-update`; see
  [dependency updates](../../dependency-updates.md#no-mistakes-releases).

## Architecture

- Generation engines live in `@vouchington/postgres/pg-schema-snapshot`. This repository keeps the
  runtime JSON catalog and live `read()` catalog adapter in the backend package. Generated Markdown
  lives under `docs/generated/postgresql/schema-snapshot`; the writer accepts a separate
  Markdown root while preserving the JSON package asset. The source package also owns the
  `PARTITION_POLICIES` / `UNBOUNDED_UNPARTITIONED_TABLES` growth maps.
- `catalog-queries.mts` — wraps platform catalog SQL with a `@data-stores/psql` transaction pinned
  with `SET LOCAL TimeZone = 'UTC'`, because `pg_get_indexdef` prints timestamptz constants in the
  session TimeZone. `readSchemaCatalog()` is the one live adapter for generation;
  individual readers stay in `@vouchington/postgres/pg-schema-snapshot`. Queries still exclude partition children and
  extension-owned objects, and never select table data. Catalog output is covered by
  `db:snapshot:check`.
- `types.mts` — re-exports `SchemaCatalog` and the versioned (`formatVersion: 2`)
  `SchemaSnapshot` type tree from the platform runtime.
- `build-snapshot.mts` — `buildSchemaSnapshot(catalog)` injects this repo's growth maps into the
  platform engine. Fully unit-tested (`__tests__/build-snapshot.*.test.mts`).
- `render-markdown.mts` — adapts the platform renderer with repository generation instructions and
  the link to the separate runtime JSON catalog. Fully unit-tested
  (`__tests__/render-markdown.*.test.mts`). Partition children are never enumerated.
- `__tests__/` — split-by-topic unit test files for `build-snapshot.mts` and `render-markdown.mts`
  live here rather than colocated, matching this package's convention elsewhere (e.g.
  `../__tests__/index.*.generated.test.mts`); `no-mistakes`'s `vitest-test-correspondence` rule
  only resolves a topic-suffixed `<stem>.<topic>.test.mts` back to its `<stem>.mts` source when the
  test lives in a `__tests__/` directory. `generate.test.mts` stays colocated since its name is an
  exact match for `generate.mts` (no suffix, no `__tests__/` needed).
- `no-mistakes-catalog.mts` — pins the `generatePostgresCatalog` options, and writes or compares
  `no-mistakes-catalog.json` with the same symlink refusals as the platform writer.
  `__tests__/generate.catalog.test.mts` covers the shared check flow.
- `generate.mts` — the live schema generator used by the snapshot workflow and the `--check` CLI.
  Exports
  `generateSchemaSnapshot({ check })` and `writeSchemaSnapshot({ snapshot, markdown, catalog, check, root, markdownRoot })`
  for unit testing against temporary JSON and Markdown directories; the direct-execution guard at the bottom only runs when
  invoked as a script. It detects missing, changed, legacy, and orphaned generated Markdown files;
  update mode removes only legacy `schema.md` and proven orphans in the generated Markdown directory. Before comparing or
  writing, generated files are passed through oxfmt's `format()` API so committed bytes match
  `oxfmt --check`.

Local development databases can be rebuilt with `db:clean`. Staging uses the private
infrastructure staging database reset runbook (the "Staging database reset" step of the
first-deploy checklist in the private `vouchington-infra` repository), which requires organization
access. Neither path resets Valkey, queues, object storage, analytics warehouse/event data, or
infrastructure state. A staging reset must also follow the
[media-delivery reset and restore runbook](../../../runbooks/media-delivery-reset-restore.md), because the
edge registry and CDN cache are retained.

## Declared Partition Policy and Physical Catalog Facts

A table's `partition` field comes from the typed
[`PARTITION_POLICIES`](../../../../backend/data-stores/psql/schema-growth-registry.mts) registry — the same registry the rest of the
codebase treats as authoritative for partition strategy and growth classification — not from live
`pg_partitioned_table` introspection. The registry's `children` policy (e.g. `monthly` vs. `default`)
is a physical partition-creation policy that can change independently of the parent table's DDL, so
the full `PartitionPolicy` object is stored, not just the partition key. `buildSchemaSnapshot` throws
if a table has `relkind = 'p'` (physically partitioned) but no `PARTITION_POLICIES` entry — every
partitioned table must be classified in the registry.

V2 also records `relationKind` and `physicalPartition` directly from `pg_class` and
`pg_partitioned_table`. Those facts describe what PostgreSQL currently enforces (`strategy` and
`key`); they intentionally remain separate from the declared registry policy, whose child cadence,
retention owner, access class, and growth classification are application policy rather than catalog
facts.

## Determinism and Completeness

- **Deterministic**: catalog-only queries, no `SELECT` of table data, no environment- or
  date-derived content. Generating twice from the same PR revision and PostgreSQL image produces
  byte-identical output.
- **Complete**: every logical application-DDL dimension (table, column, constraint, index, trigger,
  enum, view, extension, function, RLS policy, and partition policy) is captured, so any schema
  change — down to a single `COMMENT ON COLUMN` or a function body edit with no signature change —
  moves the snapshot and is caught by `db:snapshot:check`. Physical partition implementation rows
  are excluded. A top-level application foreign key must never reference a child directly; the
  PostgreSQL schema test fails such a constraint instead of normalizing it away.

Per-column `generated`/`generatedExpression` are consumed beyond documentation: the config-driven
`ON CONFLICT DO UPDATE` guard reads every `GENERATED ... STORED` column's expression from the
committed snapshot to map each generated column back to its source columns, then rejects a
config-driven seed assignment that would recompute the generated value out from under the arbiter
on replay — `VIRTUAL` columns are excluded since they never persist a stale value. See the on-conflict-generated-arbiter guard in
[static-code-analysis/README.md](../../quality/static-code-analysis/README.md).
A column's generation expression is therefore schema-affecting for that guard even when the column's
own type and nullability are unchanged.
