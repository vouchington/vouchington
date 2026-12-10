import { spawnSync } from 'node:child_process'
import { buildGeneratedViewSources } from '../backend/data-stores/psql/views/generated-view-sources.mts'
import { checkGeneratedViewSql } from './check-generated-view-sql.mts'

const migrations = 'backend/data-stores/psql/migrations/**/*.sql'
const standard = spawnSync(
  'squawk',
  [
    migrations,
    'backend/data-stores/psql/config-driven/*.sql',
    'backend/data-stores/psql/views/*.sql',
  ],
  { stdio: 'inherit' },
)
if (standard.error) throw standard.error
if (standard.status !== 0) process.exit(standard.status ?? 1)

const generatedFindings = await checkGeneratedViewSql(buildGeneratedViewSources())
if (generatedFindings.length > 0) {
  console.error(generatedFindings.join('\n'))
  process.exit(1)
}

const transactional = spawnSync(
  'squawk',
  ['--assume-in-transaction', '--reporter=json', migrations],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
)
if (transactional.error) throw transactional.error
if (transactional.status === 0) process.exit(0)
if (transactional.status !== 1) process.exit(transactional.status ?? 1)

const diagnostics: unknown = JSON.parse(transactional.stdout)
if (!Array.isArray(diagnostics) || diagnostics.length === 0) {
  throw new Error('Squawk failed without returning migration diagnostics')
}

// Fresh bootstrap can add and validate a constraint in the same transaction.
// The standard scan above still checks all ordinary constraint findings.
const findings = diagnostics.filter(
  (diagnostic: unknown) =>
    !(
      diagnostic &&
      typeof diagnostic === 'object' &&
      'rule_name' in diagnostic &&
      diagnostic.rule_name === 'constraint-missing-not-valid'
    ),
)
if (findings.length > 0) {
  console.error(JSON.stringify(findings, null, 2))
  process.exitCode = 1
}
