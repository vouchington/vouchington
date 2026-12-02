import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCompileCli } from '../../backend/services/localization/compile-catalog.mts'
import { localizationSqlitePath } from '../../backend/services/localization/database.mts'
import { installFakeVertexIfUnconfigured } from '../../dev/fake-vertex.mts'

if (!existsSync(localizationSqlitePath())) {
  const directory = mkdtempSync(join(tmpdir(), 'voucha-playwright-localization-'))
  process.once('exit', () => rmSync(directory, { recursive: true, force: true }))
  const output = join(directory, 'catalog.sqlite')
  await runCompileCli(['--source', 'localization/catalog', '--output', output])
  process.env.LOCALIZATION_SQLITE_PATH = output
}

// No Playwright project has a Google Cloud project yet, so both answer Vertex in-process.
installFakeVertexIfUnconfigured()

// The notice page shows a closed state while intake is off. Only the switch is set: the Playwright
// stack has no S3 or SES configuration, so the specs stub the submit itself.
process.env.COPYRIGHT_INTAKE_ENABLED = 'true'

// Enable local JSONL + DuckDB analytics so landing-page visit/click beacons persist for analytics views.
if (!process.env.ANALYTICS_BACKEND) {
  const analyticsDir = mkdtempSync(join(tmpdir(), 'voucha-playwright-analytics-'))
  process.once('exit', () => rmSync(analyticsDir, { recursive: true, force: true }))
  process.env.ANALYTICS_BACKEND = 'local'
  process.env.ANALYTICS_LOCAL_DIR = analyticsDir
}

await import('../../backend/entrypoints/api/serve.mts')
