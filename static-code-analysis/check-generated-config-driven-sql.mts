import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from 'no-mistakes'
import { loadGeneratedConfigDrivenSql } from '../ci/generated-ddl-inserts/load-generated-config-driven-sql.mts'

const configDrivenDir = fileURLToPath(
  new URL('../backend/data-stores/psql/config-driven/', import.meta.url),
)
const sqlInclude = ['generated/**/*.sql']

// Generators run on every deploy. They may create tables, indexes, triggers, types and functions,
// and CI runs the migrations twice to prove that repeating them is safe. These statements are
// banned even when a repeat would succeed: they destroy data or belong in migrations or views.
const rules = [
  {
    rule: 'postgres-sql-statement-policy',
    scope: 'repository',
    options: {
      sqlInclude,
      bannedStatements: [
        'TRUNCATE',
        'DROP TABLE',
        'DROP INDEX',
        'DROP VIEW',
        'DROP TYPE',
        'DROP TRIGGER',
        'DROP FUNCTION',
        'DROP PROCEDURE',
        'DROP SCHEMA',
        'DROP DATABASE',
        'CREATE VIEW',
        'CREATE SCHEMA',
        'CREATE DATABASE',
        'ALTER VIEW',
        'ALTER INDEX',
        'ALTER TYPE',
        'ALTER TRIGGER',
        'ALTER FUNCTION',
        'ALTER PROCEDURE',
        'ALTER SCHEMA',
        'ALTER DATABASE',
        'ALTER SYSTEM',
        'transaction-control',
      ],
    },
  },
  { rule: 'postgres-no-add-column', scope: 'repository', options: { sqlInclude } },
]

export async function checkGeneratedConfigDrivenSql(
  sources: readonly { file: string; sql: string }[],
): Promise<string[]> {
  using scratch = mkdtempDisposableSync(join(tmpdir(), 'voucha-generated-config-driven-'))
  mkdirSync(join(scratch.path, 'generated'))
  for (const { file, sql } of sources) {
    writeFileSync(join(scratch.path, 'generated', file.replace(/\.mts$/, '.sql')), sql)
  }
  writeFileSync(join(scratch.path, '.no-mistakes.yml'), JSON.stringify({ rules }))
  const report = await check({ root: scratch.path, only: rules.map(({ rule }) => rule) })
  return report.rules.map(finding => `${finding.file}: ${finding.message}`)
}

if (import.meta.main) {
  const sources = await loadGeneratedConfigDrivenSql(configDrivenDir)
  if (sources.length === 0) throw new Error('No config-driven SQL generators found')
  const findings = await checkGeneratedConfigDrivenSql(sources)
  if (findings.length > 0) {
    console.error(findings.join('\n'))
    process.exitCode = 1
  }
}
