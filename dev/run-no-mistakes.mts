import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'

const catalogSelector = 'requires:schemaCatalogPath'

function runPnpm(args: string[]): number {
  const result = spawnSync('pnpm', args, { stdio: 'inherit' })
  if (result.error) throw result.error
  return result.status ?? 1
}

export function runChecks(args: string[], hasDatabase: boolean, run = runPnpm): number {
  const catalogOnly = args[0] === '--catalog-only'
  const checkArgs = ['exec', 'no-mistakes', '--timeout', '180', '--lock-timeout', '55', 'check']

  if (!hasDatabase) {
    process.stdout.write('Skipping catalog-backed no-mistakes rules: DATABASE_URL is unset.\n')
    if (catalogOnly) return 0
    return run([...checkArgs, '--skip', catalogSelector, ...args])
  }

  const generated = run(['run', 'db:no-mistakes-catalog'])
  if (generated !== 0) {
    if (!catalogOnly) {
      process.stderr.write('Catalog generation failed. Running static checks only.\n')
      run([...checkArgs, '--skip', catalogSelector, ...args])
    }
    return generated
  }
  if (catalogOnly) return run([...checkArgs, '--only', catalogSelector, ...args.slice(1)])
  return run([...checkArgs, ...args])
}

if (import.meta.main) {
  if (!process.env.DATABASE_URL && existsSync('.env')) loadEnvFile('.env')
  process.exitCode = runChecks(process.argv.slice(2), Boolean(process.env.DATABASE_URL))
}
