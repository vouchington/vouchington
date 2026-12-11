import { relative, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { cruise, type ICruiseResult, type IForbiddenRuleType } from 'dependency-cruiser'
import config from '../vitest.config.mts'

const require = createRequire(import.meta.url)
const { vitestSetupReachability, backendAliases } =
  require('../backend/dependency-cruiser-rules/vitest-setup-reachability.cjs') as {
    vitestSetupReachability: (paths: string[]) => IForbiddenRuleType[]
    backendAliases: Record<string, string>
  }

function entries(value: string | string[] | undefined): string[] {
  return value === undefined ? [] : typeof value === 'string' ? [value] : value
}

// Read the actual projects rather than maintaining a parallel list that could miss a new setup.
const setupFiles = new Set<string>()
if (!config.test?.projects) throw new Error('Vitest projects are missing')
for (const project of config.test.projects) {
  if (typeof project !== 'object' || project === null || 'then' in project) {
    throw new Error('Vitest setup cruise requires inline project configuration')
  }
  const root = resolve(process.cwd(), project.root ?? '.')
  for (const file of [
    ...entries(config.test.setupFiles),
    ...entries(config.test.globalSetup),
    ...entries(project.test?.setupFiles),
    ...entries(project.test?.globalSetup),
  ]) {
    setupFiles.add(relative(process.cwd(), resolve(root, file)))
  }
}

// dependency-cruiser's public type omits enhanced-resolve's supported alias option.
const enhancedResolveOptions = {
  alias: backendAliases,
  exportsFields: ['exports'],
  conditionNames: ['import', 'require', 'node', 'default', 'types'],
  mainFields: ['browser', 'module', 'main', 'types', 'typings'],
}

for (const web of [false, true]) {
  const roots = [...setupFiles].filter(file => file.startsWith('web/') === web)
  if (roots.length === 0) continue
  // Run the two large dependency graphs sequentially to bound peak memory.
  // oxlint-disable-next-line no-await-in-loop -- bound dependency graph memory
  const result = await cruise(roots, {
    tsConfig: {
      // Shared test helpers need the integration alias map; web's @/ alias has a different root.
      fileName: web ? 'web/tsconfig.dependency-cruiser.json' : 'integration-tests/tsconfig.json',
    },
    tsPreCompilationDeps: true,
    doNotFollow: { path: 'node_modules' },
    enhancedResolveOptions,
    moduleSystems: ['es6', 'cjs'],
    ruleSet: { forbidden: vitestSetupReachability(roots) },
    validate: true,
  })
  const violations = (result.output as ICruiseResult).summary.violations
  for (const violation of violations) {
    console.error(`${violation.rule.name}: ${violation.from} reaches ${violation.to}`)
  }
  if (violations.length > 0) process.exitCode = 1
}
