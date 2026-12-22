import assert from 'node:assert/strict'
import { checkGeneratedConfigDrivenSql } from '../check-generated-config-driven-sql.mts'

// Run alongside the SQL check so these fixtures exercise the actual No Mistakes policies.
const rejected = {
  // A quoted identifier must not hide the statement after it.
  'quoted-comment': [`SELECT 1 AS "a--b"; DROP TABLE users;`, 'DROP TABLE'],
  'quoted-apostrophe': [`SELECT 1 AS "it's"; DROP TABLE users;`, 'DROP TABLE'],
  'guarded-truncate': [
    'DO $$ BEGIN IF EXISTS (SELECT 1 FROM t) THEN TRUNCATE t; END IF; END $$;',
    'TRUNCATE',
  ],
  'single-quoted-block': [`DO 'BEGIN DROP INDEX IF EXISTS i; END';`, 'DROP INDEX'],
  'executed-literal': [`DO $$ BEGIN EXECUTE 'CREATE VIEW v AS SELECT 1'; END $$;`, 'CREATE VIEW'],
  'add-column': ['ALTER TABLE t ADD score int;', 'ADD COLUMN'],
  'executed-add-column': [
    `DO $$ BEGIN EXECUTE 'ALTER TABLE t ADD COLUMN IF NOT EXISTS score int'; END $$;`,
    'ADD COLUMN',
  ],
} as const
const accepted = {
  'guarded-type': `DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 's') THEN
    CREATE TYPE s AS ENUM ('a');
  END IF;
END $$;`,
  'sql-in-text': `INSERT INTO prompts (body) VALUES ('DROP TABLE users; /*'); CREATE TABLE IF NOT EXISTS t (id uuid);`,
  'sql-in-comment': '-- DROP TABLE users;\nCREATE INDEX IF NOT EXISTS i ON t (id);',
} as const

const findings = await checkGeneratedConfigDrivenSql([
  ...Object.entries(rejected).map(([name, [sql]]) => ({ file: `${name}.mts`, sql })),
  ...Object.entries(accepted).map(([name, sql]) => ({ file: `${name}.mts`, sql })),
])
for (const [name, [, statement]] of Object.entries(rejected)) {
  assert.ok(
    findings.some(finding => finding.includes(`${name}.sql`) && finding.includes(statement)),
    `${name} must be rejected for ${statement}: ${findings.join('\n')}`,
  )
}
for (const name of Object.keys(accepted)) {
  assert.deepEqual(
    findings.filter(finding => finding.includes(`${name}.sql`)),
    [],
  )
}
