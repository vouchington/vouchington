# Schema Checks

[Back to Tests and Checks](tests.md#schema-checks)

## Coverage visibility

`backend-postgres-schema` runs without `--coverage`, and the backend area's patch-coverage gate merges LCOV only from the module, unit, and credentialed suites. Source whose only non-mocked call site is a schema test (for example the live-DB catalog helpers) is correctly tested but invisible to that gate, so it is wrapped in `/* v8 ignore start */` / `/* v8 ignore stop */`.

## Ownership

Schema catalog assertions own declared foreign-key actions. Runtime lifecycle effects belong in their service or integration suites, not in redundant `DELETE FROM users` probes, each of which traverses the full high-fanout inbound foreign-key graph.
