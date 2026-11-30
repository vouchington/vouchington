import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import picomatch from 'picomatch'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { primaryPathFilters } from '../test-helpers/path-filter-test-fixtures.mts'

type Step = { if?: string; run?: string; uses?: string; with?: Record<string, string> }
type Job = {
  if?: string
  needs?: string[]
  strategy?: { matrix: { shard: string[] } }
  steps?: Step[]
  with?: Record<string, unknown>
}
type Workflow = {
  on: Record<string, { inputs?: Record<string, { default: boolean }> } | null>
  jobs: Record<string, Job>
}

const readWorkflow = (name: string) =>
  parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8')) as Workflow
const workflow = readWorkflow('explain-analyze')
const gate = workflow.jobs['explain-analyze-gates']!
const [checkShardResult, ...analysisSteps] = gate.steps!

describe('EXPLAIN change selection and required result', () => {
  const selectsExplain = picomatch(primaryPathFilters['explain-analyze']!, { dot: true })
  it.each([
    ['web/components/topics/topic-card.tsx', false],
    ['docs/development/ci.md', false],
    ['backend/modules/feed-query-builders/discoverability-sql.mts', true],
    ['backend/.env.example', true],
    ['ts-shared/utils/package.json', true],
    ['api-contracts/package.json', true],
    ['email-templates/package.json', true],
    ['pnpm-lock.yaml', true],
    ['.github/workflows/prepare-postgres.yml', true],
    ['.github/workflows/explain-analyze-seeded-data-directory.sh', true],
  ] as const)('selects EXPLAIN for %s only when it can affect the run', (path, expected) => {
    expect(selectsExplain(path)).toBe(expected)
  })

  it.each(['pull_request', 'merge_group'])('reports the same EXPLAIN gate for %s', event => {
    const backend = readWorkflow('backend')
    const caller = backend.jobs['test-explain-analyze']!
    expect(backend.on).toHaveProperty(event)
    expect(caller.needs).toEqual(['changes', 'prepare-postgres'])
    expect(caller.if).toContain("needs.prepare-postgres.result == 'skipped'")
    expect(caller.with?.skip_explain).toBe(
      "${{ needs.changes.outputs.explain-analyze == 'false' }}",
    )
    expect(backend.jobs.backend?.needs).toContain('test-explain-analyze')
    expect(gate.if).toBe('${{ !cancelled() }}')
  })

  it('keeps full runs as the default and bypasses resource setup on an intentional skip', () => {
    expect(workflow.on.workflow_call?.inputs?.skip_explain?.default).toBe(false)
    expect(workflow.jobs['prepare-postgres']?.if).toContain('!inputs.skip_explain')
    expect(workflow.jobs['seed-explain']?.if).toContain('!inputs.skip_explain')
    expect(workflow.jobs['explain-analyze']?.if).toContain("needs.seed-explain.result == 'success'")
    expect(analysisSteps.every(step => step.if?.includes('!inputs.skip_explain'))).toBe(true)
  })

  it.each([
    ['skipped', 'skipped', 0],
    ['success', 'success', 0],
    ['success', 'skipped', 1],
    ['success', 'failure', 1],
    ['success', 'cancelled', 1],
    ['skipped', 'failure', 1],
  ] as const)('expects %s, receives %s, and exits %s', (expected, actual, status) => {
    const result = spawnSync('bash', ['-e', '-c', checkShardResult!.run!], {
      env: {
        ...process.env,
        EXPECTED_RESULT: expected,
        SHARD_RESULT: actual,
        GITHUB_STEP_SUMMARY: '/dev/null',
      },
    })
    expect(result.status).toBe(status)
  })
})

describe('explain-analyze gate artifact download', () => {
  it('waits for exactly the artifacts the shard matrix uploads', () => {
    const shards = workflow.jobs['explain-analyze']?.strategy?.matrix.shard ?? []
    const download = analysisSteps.find(step => step.with?.pattern === 'explain-analyze-results-*')

    expect(shards.length).toBeGreaterThan(0)
    const expected = (download?.with?.['expected-names'] ?? '').split(/\s+/).filter(Boolean)
    expect(expected.toSorted()).toEqual(
      shards.map(shard => `explain-analyze-results-${shard}`).toSorted(),
    )
  })
})
