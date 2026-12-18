import { gunzipSync, gzipSync } from 'node:zlib'

import { projectToJob } from '../vitest/project-ownership-registry.mts'

export const vitestSuites = {
  'test-backend-credentialed': 'backend-credentialed',
  'test-backend-modules': 'backend-modules',
  'test-backend-unit': 'backend-unit',
  'test-postgres-schema': 'postgres-schema',
  'test-web': 'web',
  'test-web-api': 'web-api',
  'test-web-integration': 'web-integration',
} as const

type VitestSuite =
  | (typeof vitestSuites)[keyof typeof vitestSuites]
  | 'storybook-node'
  | 'storybook-browser'

function suiteForProject(project: string): VitestSuite | undefined {
  const job = projectToJob()[project]
  if (job === 'storybook') {
    return project === 'web-storybook-browser' ? 'storybook-browser' : 'storybook-node'
  }
  return vitestSuites[job as keyof typeof vitestSuites]
}

type SelectedTest = {
  test_file?: unknown
  targets?: Array<{ runner?: unknown; project?: unknown }>
}

function readTests(text: string): SelectedTest[] {
  const plan = JSON.parse(text) as {
    fallback_triggered?: unknown
    fallback_reason?: unknown
    selected_tests?: unknown
  }
  if (plan.fallback_triggered === true) {
    throw new Error(
      typeof plan.fallback_reason === 'string' ? plan.fallback_reason : 'framework fallback',
    )
  }
  if (plan.fallback_triggered !== false || !Array.isArray(plan.selected_tests)) {
    throw new Error('malformed test plan')
  }
  return plan.selected_tests as SelectedTest[]
}

function testPath(test: SelectedTest): string {
  if (typeof test.test_file !== 'string') throw new Error('missing planned test path')
  const file = test.test_file.replace(/^\.\//, '')
  if (!file || /^[-/]/.test(file) || /[\s\\]/.test(file) || file.split('/').includes('..')) {
    throw new Error('invalid planned test path')
  }
  return file
}

export function vitestSelection(text: string): Map<VitestSuite, string[]> {
  const suites = new Map<VitestSuite, Set<string>>()
  for (const test of readTests(text)) {
    const file = testPath(test)
    if (!Array.isArray(test.targets) || test.targets.length === 0) {
      throw new Error('missing Vitest target')
    }
    for (const target of test.targets) {
      if (
        target.runner !== 'vitest' ||
        typeof target.project !== 'string' ||
        !Object.hasOwn(projectToJob(), target.project)
      ) {
        throw new Error('unrecognized Vitest target')
      }
      const suite = suiteForProject(target.project)
      if (suite === undefined) continue
      const files = suites.get(suite) ?? new Set<string>()
      files.add(file)
      suites.set(suite, files)
    }
  }
  return new Map([...suites].map(([suite, files]) => [suite, [...files].toSorted()]))
}

export function playwrightSelection(
  text: string,
  directory: 'tests' | 'credentialed' = 'tests',
): string[] {
  const specs = new Set<string>()
  for (const test of readTests(text)) {
    const file = testPath(test)
    if (file.startsWith(`playwright/${directory}/`) && file.endsWith('.spec.mts')) specs.add(file)
  }
  return [...specs].toSorted()
}

// Job outputs and process environments have size limits. Compress paths before passing the plan
// between jobs. An empty output requests a full suite; [] is a successful empty selection.
export function encodeSelection(files: readonly string[]): string {
  if (files.length === 0) return '[]'
  const encoded = gzipSync(JSON.stringify(files)).toString('base64')
  if (encoded.length > 100_000)
    throw new Error('test selection exceeds the environment size budget')
  return encoded
}

export function decodeSelection(encoded = ''): string[] | undefined {
  if (encoded === '') return undefined
  if (encoded === '[]') return []
  return JSON.parse(gunzipSync(Buffer.from(encoded, 'base64')).toString('utf8')) as string[]
}

if (import.meta.main) {
  process.stdout.write(decodeSelection(process.env['CI_TEST_SELECTION'])?.join(' ') ?? '')
}
