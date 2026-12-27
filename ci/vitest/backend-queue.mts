import { globSync } from 'node:fs'
import { matchesGlob } from 'node:path'
import { backendRealGlideTestFiles } from '../../test-helpers/vitest-config/backend-data-projects.mts'

// Use the Vitest project's globs on a planner selection. For a full run without timings,
// partition a stable inventory explicitly. An empty Bun --shard writes no report.
export function queueShardFiles(args: string[], cwd = process.cwd()): string[] {
  if (args[0] !== '--shard') {
    return args.filter(file => backendRealGlideTestFiles.some(glob => matchesGlob(file, glob)))
  }
  const [index, total] = args[1].split('/').map(Number)
  if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || index > total) {
    throw new Error(`Invalid backend queue shard: ${args[1]}`)
  }
  const files = globSync(backendRealGlideTestFiles, {
    cwd,
    exclude: ['**/node_modules/**', '**/.git/**'],
  })
  return files.toSorted().filter((_, i) => i % total === index - 1)
}

if (import.meta.main) console.log(queueShardFiles(process.argv.slice(2)).join(' '))
