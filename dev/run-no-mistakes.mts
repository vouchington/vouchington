import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'

const catalogSelector = 'requires:schemaCatalogPath'

function runPnpm(args: string[]): number {
  const result = spawnSync('pnpm', args, { stdio: 'inherit' })
  if (result.error) throw result.error
  return result.status ?? 1
}

function main(args: string[]): number {
  const catalogOnly = args[0] === '--catalog-only'
  const checkArgs = ['exec', 'no-mistakes', '--timeout', '180', '--lock-timeout', '55', 'check']
  if (!process.env.DATABASE_URL && existsSync('.env')) loadEnvFile('.env')

  if (!process.env.DATABASE_URL) {
    process.stdout.write('Skipping catalog-backed no-mistakes rules: DATABASE_URL is unset.\n')
    if (catalogOnly) return 0
    return runPnpm([...checkArgs, '--skip', catalogSelector, ...args])
  }

  const generated = runPnpm(['run', 'db:no-mistakes-catalog'])
  if (generated !== 0) return generated
  if (catalogOnly) return runPnpm([...checkArgs, '--only', catalogSelector, ...args.slice(1)])
  return runPnpm([...checkArgs, ...args])
}

process.exitCode = main(process.argv.slice(2))
