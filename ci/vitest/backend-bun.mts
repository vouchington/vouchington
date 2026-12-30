import { globSync } from 'node:fs'
import { matchesGlob } from 'node:path'
import { backendCoreProjects } from '../../test-helpers/vitest-config/backend-core-projects.mts'
import {
  backendDataProjects,
  backendRealGlideTestFiles,
} from '../../test-helpers/vitest-config/backend-data-projects.mts'

// The ordinary shards share one file list. Keep each Bun invocation within its Vitest project.
function projectPatterns(project: string) {
  if (project === 'backend-real-glide-mq') {
    return { include: backendRealGlideTestFiles, exclude: ['**/node_modules/**', '**/.git/**'] }
  }
  for (const entry of [...backendCoreProjects, ...backendDataProjects]) {
    if (typeof entry !== 'object' || !('test' in entry)) continue
    const test = entry.test
    if (test?.name === project && test.include && test.exclude)
      return { include: test.include, exclude: test.exclude }
  }
  throw new Error(`Unknown backend project: ${project}`)
}

export function backendBunFiles(project: string, args: string[], cwd = process.cwd()): string[] {
  const { include, exclude } = projectPatterns(project)
  if (args[0] !== '--shard') {
    return args.filter(
      file =>
        include.some(glob => matchesGlob(file, glob)) &&
        !exclude.some(glob => matchesGlob(file, glob)),
    )
  }
  // When timings are absent split each inventory explicitly. Empty Bun shards write no report.
  const [index, total] = args[1].split('/').map(Number)
  if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || index > total) {
    throw new Error(`Invalid backend shard: ${args[1]}`)
  }
  const files = globSync(include, { cwd, exclude })
  return files.toSorted().filter((_, i) => i % total === index - 1)
}

// A project name on each line preserves empty assignments across shell command substitution.
export function backendBunAssignments(args: string[], cwd = process.cwd(), includeStores = false) {
  const projects = [
    'backend-real-glide-mq',
    'backend/analytics-integration',
    'backend-mocks',
    'backend-migration-initializers',
  ]
  const assignments = projects.map(project => backendBunFiles(project, args, cwd))
  const stores =
    includeStores || args[0] !== '--shard' ? backendBunFiles('backend-data-stores', args, cwd) : []
  // --shard partitions each project's own inventory. Explicit lists instead
  // share a single inventory, and the shell uses the native count to skip Vitest.
  if (args[0] !== '--shard') {
    const remaining = new Set(args)
    if (remaining.size !== args.length) throw new Error('Duplicate backend shard path')
    for (const files of [...assignments, stores]) {
      for (const file of files) {
        if (!remaining.delete(file)) throw new Error(`Multiple backend shard owners for ${file}`)
      }
    }
    if (remaining.size) throw new Error(`Unowned backend shard files: ${[...remaining].join(', ')}`)
  }
  const plan = projects.map((project, index) => [project, ...assignments[index]].join(' '))
  if (includeStores) plan.push(['backend-data-stores', ...stores].join(' '))
  return plan
}

if (import.meta.main) {
  const includeStores = process.argv[2] === '--include-stores'
  console.log(
    backendBunAssignments(
      process.argv.slice(includeStores ? 3 : 2),
      process.cwd(),
      includeStores,
    ).join('\n'),
  )
}
