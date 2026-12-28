import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import {
  requiredNamedStep,
  requiredStepRun,
  type WorkflowJob,
} from '../test-helpers/workflow-fixtures.mts'

function installFilters(workflow: string, job: string): string[] {
  const source = readFileSync(`.github/workflows/${workflow}.yml`, 'utf8')
  const { jobs } = parse(source) as { jobs: Record<string, WorkflowJob> }
  const setup = jobs[job]?.steps?.find(
    step =>
      step.uses === './.github/actions/setup-backend' ||
      step.uses?.startsWith('vouchington/vouchington-tooling/.github/actions/setup-node-pnpm@'),
  )
  const filters = setup?.with?.['install-filters']
  if (typeof filters !== 'string' || !filters.trim())
    throw new Error(`Missing install filters for ${workflow}#${job}`)
  return filters
    .trim()
    .split('\n')
    .map(filter => filter.trim())
}

describe('CI workspace installs', () => {
  it('installs every regular suite dependency under the forward clock', () => {
    const suites = installFilters('forward-clock', 'suites')
    for (const filters of [
      installFilters('tests-backend-modules', 'backend-modules'),
      installFilters('tests-backend-unit', 'backend-tests'),
      installFilters('tests-web-api', 'web-api-tests'),
    ]) {
      expect(suites).toEqual(expect.arrayContaining(filters))
    }
  })

  it('installs the Storybook build and its Cloudflare auth worker together', () => {
    expect(installFilters('main-storybook', 'publish-storybook')).toEqual(
      expect.arrayContaining(['web...', '@voucha/cloudflare-worker...']),
    )
  })

  it('installs the workspaces that own route bounds and native coverage', () => {
    expect(installFilters('tests-tooling', 'i18n-route-bounds')).toContain(
      '@voucha/static-code-analysis...',
    )
    expect(installFilters('tests-postgres-schema', 'postgres-schema-tests')).toContain(
      '@voucha/ci...',
    )
  })

  it('scopes area patch coverage installs to @voucha/ci without lifecycle scripts', () => {
    const source = readFileSync('.github/workflows/ci-area-coverage.yml', 'utf8')
    const { jobs } = parse(source) as { jobs: Record<string, WorkflowJob> }
    const setup = jobs.coverage?.steps?.find(step =>
      step.uses?.startsWith('vouchington/vouchington-tooling/.github/actions/setup-node-pnpm@'),
    )

    expect(installFilters('ci-area-coverage', 'coverage')).toEqual(['@voucha/ci...'])
    expect(setup?.with?.['install-scripts']).toBe('false')
  })

  it('checks integration tests in the full workspace so web can skip the backend install', () => {
    const source = readFileSync('.github/workflows/static-code-analysis.yml', 'utf8')
    const { jobs } = parse(source) as { jobs: Record<string, WorkflowJob> }

    expect(installFilters('static-code-analysis', 'static-types-web')).toEqual([
      'web...',
      '@lambdas/*...',
      '@voucha/cloudflare-worker...',
    ])
    const check = requiredNamedStep(jobs['static-code-analysis'], 'Typecheck integration-tests')
    expect(requiredStepRun(check)).toContain('integration-tests/tsconfig.json')
  })

  it.each(['listed', 'rest'])('passes the same %s paths to both type-aware linters', shard => {
    const source = readFileSync('.github/workflows/static-code-analysis.yml', 'utf8')
    const { jobs } = parse(source) as { jobs: Record<string, WorkflowJob> }
    const step = requiredNamedStep(jobs['static-oxlint'], 'Lint shard')
    const script = `
      bun() { echo "bun $*"; }
      pnpm() { echo "pnpm $*"; }
      ${requiredStepRun(step)}
    `
    function command(linter: string) {
      return execFileSync('bash', ['-ec', script], {
        encoding: 'utf8',
        env: { ...step.env, GITHUB_WORKSPACE: process.cwd(), SHARD: shard, LINTER: linter },
      }).trim()
    }
    const paths = ['backend/services', 'backend/test-helpers', 'backend/api']
      .map(path => (shard === 'listed' ? path : `--ignore-pattern=${path}`))
      .join(' ')
    expect(command('oxlint')).toBe(`pnpm exec oxlint --type-aware --deny-warnings ${paths}`)
    expect(command('bun-lint')).toBe(`bun lint --no-script --type-aware --max-warnings=0 ${paths}`)
  })

  it('keeps the filtered lint shard to the directories its backend install covers', () => {
    const source = readFileSync('.github/workflows/static-code-analysis.yml', 'utf8')
    const { jobs } = parse(source) as { jobs: Record<string, WorkflowJob> }
    const lint = jobs['static-oxlint']?.steps?.find(step => step.name === 'Lint shard')
    const listed = String(lint?.env?.LISTED_DIRS).split(' ')

    expect(installFilters('static-code-analysis', 'static-oxlint')).toEqual([
      "${{ matrix.shard == 'listed' && '{./backend/**}...' || '' }}",
    ])
    expect(listed.filter(dir => !dir.startsWith('backend/'))).toEqual([])
  })
})
