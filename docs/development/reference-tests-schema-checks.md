# Schema Checks

[Back to Tests and Checks](tests.md#schema-checks)

PostgreSQL final-state schema invariants run against a restored, migration-prepared baseline. Nothing checks the live schema after the production migration task applies migrations; see [staging schema drift](postgresql/reference-migrations-views-and-config-driven.md#staging-schema-drift-pre-launch-only).

Database preparation checks staging RSS seed data and its publisher relations before archiving the baseline. A schema snapshot cannot establish that a configuration-dependent seed ran in the intended order or that its publisher relation actually exists, so this check reads the resulting rows without applying SQL inside a test.

## Coverage visibility

`backend-postgres-schema` runs without `--coverage`, and the backend area's patch-coverage gate merges LCOV only from the module, unit, and credentialed suites. Source whose only non-mocked call site is a schema test (for example the live-DB catalog helpers) is correctly tested but invisible to that gate, so it is wrapped in `/* v8 ignore start */` / `/* v8 ignore stop */`.

## Ownership

Schema catalog assertions own declared foreign-key actions. Runtime lifecycle effects belong in their service or integration suites, not in redundant `DELETE FROM users` probes, each of which traverses the full high-fanout inbound foreign-key graph.

Setup and assertions for schema tests live behind typed APIs in the approved `test-helpers/**` roots; raw SQL executors and statement types stay implementation details of those APIs. Do not add nested `test-helpers` directories, alternate aliases, or forwarding modules.

## Contracts checked before the database dump

PostgreSQL preparation checks topic-merge foreign keys, replay safety for config-driven inserts,
view predicate coverage, monetary storage, relational storage, and schema allowlist freshness
against the newly migrated database. These checks use the catalog as parsed by the migrations,
before PostgreSQL reparses expressions during dump and restore. The local PostgreSQL schema
target runs the same live checks after migration.

## Snapshot

The committed schema snapshot is checked against the freshly migrated database before it is dumped. PostgreSQL can reparse equivalent check and trigger expressions during restoration, so comparing the restored text would obscure whether the canonical creators produced the expected schema. Generation and verification use the same pinned PostgreSQL image; its digest and the generated extension-version snapshot must move together to prevent mutable-tag drift across persistent Docker hosts. See [schema snapshot generation](postgresql/schema-snapshot/README.md) for the update and verification runbook.

Prelaunch index changes belong in their canonical creators; there is no cross-revision index-rename deployment check.

## Stale local databases

After a rebase that touches migrations, a local database can lag (a pre-launch migration edited in place gained columns used by managed views). Rerun `./dev/initialize web`, then `./dev/reset` if validation still reports missing schema, blocked view recreation, or stale columns, following [Initialization modes](local-development/reference-initialization-modes.md).
