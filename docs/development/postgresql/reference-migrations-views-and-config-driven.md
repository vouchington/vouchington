# Migrations, Views, and Config-Driven

[Back to PostgreSQL Data Store](README.md#contents)

[migrate.mts](../../../backend/data-stores/psql/migrate.mts) applies three buckets of schema objects.

- `migrations/` holds the canonical fixed schema, run once per fresh database and tracked in a
  ledger. Edit the owning creator in place before launch and rebuild disposable databases; never
  add a forward `ALTER TABLE ADD COLUMN` because an earlier app version had another shape. Indexes
  live in their table creator, in the same transaction as the ledger insert.
- `config-driven/` holds seeds and generators (entity relations, vote tables, partitions) that
  replay on every bootstrap, so everything in it must be idempotent and convergent. A seed
  `ON CONFLICT DO UPDATE` must not accumulate (`col = col + 1`) or assign a bare volatile value.
- `views/` holds managed views, replayed on every bootstrap. Register TypeScript view builders in
  [`generated-view-sources.mts`](../../../backend/data-stores/psql/views/generated-view-sources.mts)
  so their SQL runs alongside the remaining SQL files in filename order. Builders compose
  parameter-free SQL fragments from the same helpers as service queries. A forced rebuild drops
  only managed views with `RESTRICT`, so an unmanaged dependent blocks the rebuild. Removing a
  definition leaves the view on existing databases, so a removal needs a reset or a manual drop.

The migration runner owns each fixed migration's transaction. The `postgres-sql-statement-policy`
check rejects explicit transaction control in fixed migrations, including `BEGIN`, `COMMIT`,
and savepoints. `pnpm run squawk` also checks fixed migrations in transaction-aware mode and
checks migrations, seeds, and views in its standard pass. On fresh bootstrap the runner can add
and validate a constraint in one transaction, so the transaction-aware pass permits that pattern.
The SQL check passes rendered view sources to Squawk and the same PostgreSQL identifier-length rule
used for raw SQL views.

Canonical config-driven generators are explicit lazy dependencies of the runner so static analysis
can verify their runtime use without export exceptions. Lazy loading preserves bootstrap ordering
and avoids initializing later generators before earlier files finish. Bootstrap APIs stay on the
migration subpath so ordinary query imports do not pull configuration writers into read-only evals.

The Amex all-cards parent and its URL validation rule are invariant application data because
referral unfurling identifies that parent by its canonical slug. Bootstrap provisions them without
the optional sample CSV import; per-card program catalogs remain import-managed data.

Refreshed materialized-view contracts run in native CI preflights against the migrated database.
They exercise real PostgreSQL refreshes together with their HTTP, service, and queue consumers;
the database unit suite keeps DML and non-DDL validation checks. This preserves snapshot behavior
without introducing schema mutation into shared unit fixtures. A failed snapshot contract is a
projection or eligibility failure to diagnose, not a reason to reset unit resources.

Prelaunch storage rules: [psql AGENTS.md](../../../backend/data-stores/psql/AGENTS.md#prelaunch-storage).

## Staging Schema Drift (Pre-launch Only)

Pre-launch staging data is disposable; canonical schema edits require an operator-controlled
rebuild, not config-driven repair generators. One check catches drift:

- **Checksum mismatch**: each ledger row records a SHA-256 of the migration SQL. A file edited in
  place after a database applied it fails the run before any SQL executes, instead of being
  skipped or re-applied. A ledger row with no checksum also fails; recreate that database.

CI checks final schema contracts on a fresh database built from the
[canonical migrations](../../../backend/data-stores/psql/migrations),
[config-driven creators](../../../backend/data-stores/psql/config-driven),
and [managed views](../../../backend/data-stores/psql/views). The staging and production migration
tasks check the migration ledger. Preserve existing `CREATE TABLE` column order when refining a
creator and validate against a complete fresh migration.

Extension versions are provisioned by the platform, not by migrations: managed Postgres, Homebrew,
and CI images each install whatever version they bundle. Do not pin
`CREATE EXTENSION ... VERSION`: it only works when the version matches that install's base script,
so a pin that satisfies Aurora breaks other environments.

Staging reset is the "Staging database reset" step in the private `vouchington-infra` runbook, which requires organization access; it is a manual operator procedure, coordinated
with the [media-delivery reset and restore runbook](../../runbooks/media-delivery-reset-restore.md).
Production has not launched; follow [One current contract](../../../AGENTS.md).

`db:seed` is local development only and exits non-zero in production or staging. Staging gets a few
real RSS feeds from a config-driven generator so its crawl pipeline has data after each reset.
