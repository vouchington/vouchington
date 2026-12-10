import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, resolveConfig } from 'no-mistakes'
import { buildGeneratedViewSources } from '../backend/data-stores/psql/views/generated-view-sources.mts'

const repoRoot = fileURLToPath(new URL('../', import.meta.url))
const views = 'backend/data-stores/psql/views'
const identifierRule = 'postgres-identifier-length'

async function checkGeneratedViewSql(
  sources: readonly { name: string; sql: string }[],
): Promise<string[]> {
  using scratch = mkdtempDisposableSync(join(tmpdir(), 'voucha-generated-views-'))
  const folder = join(scratch.path, views)
  mkdirSync(folder, { recursive: true })
  const paths = sources.map(({ name, sql }) => {
    const path = join(folder, name.replace(/\.mts$/, '.sql'))
    writeFileSync(path, sql)
    return path
  })

  const config = await resolveConfig({ root: repoRoot, view: 'declared' })
  const rules = config.rules?.filter(rule => rule.rule === identifierRule)
  if (!rules?.length) throw new Error(`Missing ${identifierRule} policy for generated views`)
  writeFileSync(join(scratch.path, '.no-mistakes.yml'), JSON.stringify({ rules }))
  const report = await check({ root: scratch.path, only: [identifierRule] })

  const squawk = spawnSync('squawk', paths, { encoding: 'utf8' })
  if (squawk.error) throw squawk.error
  if (squawk.status !== 0 && squawk.status !== 1) {
    throw new Error(`Squawk failed for generated views: ${squawk.stderr}`)
  }

  const squawkFindings = squawk.status === 1 ? [squawk.stdout + squawk.stderr] : []
  return [...report.rules.map(finding => finding.message), ...squawkFindings]
}

if (import.meta.main) {
  const findings = await checkGeneratedViewSql(buildGeneratedViewSources())
  if (findings.length > 0) {
    console.error(findings.join('\n'))
    process.exitCode = 1
  }
}
