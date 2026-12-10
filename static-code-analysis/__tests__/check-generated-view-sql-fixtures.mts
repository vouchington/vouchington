import assert from 'node:assert/strict'
import { checkGeneratedViewSql } from '../check-generated-view-sql.mts'

// Run alongside the SQL check so these fixtures exercise the actual No Mistakes policies.
const findings = await checkGeneratedViewSql([
  { name: 'timeout.mts', sql: "SET LOCAL statement_timeout = '1s';" },
  { name: 'offset.mts', sql: 'CREATE VIEW example AS SELECT 1 OFFSET 1;' },
])
const diagnostics = findings.join('\n')
assert.match(diagnostics, /timeout\.sql:.*must not change PostgreSQL setting `statement_timeout`/)
assert.match(diagnostics, /offset\.sql:.*do not use SQL OFFSET/)
