import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { EXPLAIN_SHARDS } from '../../backend/scripts/explain-analyze/explain-shards.mts'
import picomatch from 'picomatch'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { primaryPathFilters } from '../test-helpers/path-filter-test-fixtures.mts'

type Step = {
  id?: string
  if?: string
  env?: Record<string, string>
  'continue-on-error'?: boolean
  run?: string
  uses?: string
  with?: Record<string, string>
}
type Job = {
  if?: string
  needs?: string[]
  outputs?: Record<string, string>
  strategy?: { 'fail-fast': string; matrix: { shard: string } }
  steps?: Step[]
  with?: Record<string, unknown>
}
type Workflow = {
  on: Record<string, { inputs?: Record<string, { default: boolean | string }> } | null>
  jobs: Record<string, Job>
}

const readWorkflow = (name: string) =>
  parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8')) as Workflow
const workflow = readWorkflow('explain-analyze')
const gate = workflow.jobs['explain-analyze-gates']!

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
    ['articles/why-voucha.md', true],
    ['seed/software-engineering-topics.csv', true],
    ['pnpm-lock.yaml', true],
    ['.github/workflows/prepare-postgres.yml', true],
    ['.github/workflows/explain-analyze-seeded-data-directory.sh', true],
    ['.github/workflows/explain-shard-selection-run.mts', true],
  ] as const)('selects EXPLAIN for %s only when it can affect the run', (path, expected) => {
    expect(selectsExplain(path)).toBe(expected)
  })

  it('stops sibling shards only for merge groups and propagates producer failures', () => {
    expect(workflow.jobs['explain-analyze']?.strategy?.['fail-fast']).toBe(
      "${{ github.event_name == 'merge_group' }}",
    )
    for (const id of ['seed-explain', 'explain-analyze']) {
      expect(workflow.jobs[id]).not.toHaveProperty('continue-on-error')
    }
  })

  it.each(['pull_request', 'merge_group'])('reports the same EXPLAIN gate for %s', event => {
    const backend = readWorkflow('backend-web')
    const caller = backend.jobs['test-explain-analyze']!
    expect(backend.on).toHaveProperty(event)
    expect(caller.needs).toEqual([
      'changes',
      'prepare-postgres',
      'explain-shard-selection',
      'static-analysis',
    ])
    expect(caller.if).toContain("needs.prepare-postgres.result == 'skipped'")
    expect(caller.with?.selected_shards).toBe('${{ needs.explain-shard-selection.outputs.shards }}')
    for (const reason of [
      "needs.changes.outputs.explain-analyze == 'false'",
      "needs.changes.outputs.area-backend != 'true'",
      "needs.explain-shard-selection.outputs.shards == '[]'",
    ])
      expect(caller.with?.skip_explain).toContain(reason)
    expect(backend.jobs.backend?.needs).toContain('test-explain-analyze')
    expect(gate.if?.split(/\s+/).join(' ')).toBe(
      "!cancelled() && (github.event_name != 'merge_group' || (needs.seed-explain.result != 'failure' && needs.explain-analyze.result != 'failure'))",
    )
    expect(gate.needs).toEqual(['seed-explain', 'explain-analyze'])
    expect(workflow.jobs).not.toHaveProperty('analyze-explain-results')
    for (const command of [
      'merge-shard-results.mts',
      'analyze.mts',
      'artifact-upload-outcome.mts',
    ]) {
      const requiredStep = gate.steps?.find(step => step.run?.includes(command))
      expect(requiredStep?.run).toContain(command)
      expect(requiredStep?.['continue-on-error']).toBeUndefined()
    }
  })

  it('plans merge groups from the same base used by CI change detection', () => {
    const changes = readWorkflow('ci-detect-changes').jobs['detect-changes']!
    const jobs = readWorkflow('backend-web').jobs
    expect(jobs.changes?.with?.['queue-entry-only']).toBe(true)
    expect(jobs.plan?.steps?.find(step => step.id === 'range')?.env?.MERGE_BASE).toBe(
      '${{ needs.changes.outputs.merge-queue-base }}',
    )
    const planner = jobs['explain-shard-selection']!
    const plan = planner.steps?.find(step => step.id === 'plan')

    expect(changes.outputs?.['merge-queue-base']).toBe(
      '${{ steps.merge-queue-range.outputs.base }}',
    )
    expect(planner.needs).toEqual(['changes', 'static-analysis'])
    expect(planner.if).toBe(
      "!cancelled() && needs.changes.result == 'success' && (github.event_name != 'pull_request' || needs.static-analysis.result == 'success') && (github.event_name == 'pull_request' || github.event_name == 'merge_group') && needs.changes.outputs.area-backend == 'true' && needs.changes.outputs.explain-analyze != 'false'",
    )
    expect(plan?.env?.['EXPLAIN_DIFF_BASE']).toBe(
      "${{ github.event_name == 'pull_request' && 'HEAD^1' || needs.changes.outputs.merge-queue-base }}",
    )
  })

  it('keeps full runs as the default and bypasses resource setup on an intentional skip', () => {
    expect(workflow.on.workflow_call?.inputs?.skip_explain?.default).toBe(false)
    expect(workflow.on.workflow_call?.inputs?.selected_shards?.default).toBe('')
    expect(
      readWorkflow('main-tests').jobs['explain-analyze']?.with?.selected_shards,
    ).toBeUndefined()
    expect(workflow.jobs['prepare-postgres']?.if).toContain('!inputs.skip_explain')
    expect(workflow.jobs['seed-explain']?.if).toContain('!inputs.skip_explain')
    expect(workflow.jobs['explain-analyze']?.if).toContain("needs.seed-explain.result == 'success'")
    expect(gate.steps?.[0]?.id).toBe('explain-prerequisites')
    expect(gate.steps?.slice(1).map(step => step.if)).toEqual(
      gate.steps
        ?.slice(1)
        .map(() => expect.stringContaining("needs.seed-explain.result == 'success'")),
    )
  })

  it('fails planning when the diff base is missing', () => {
    const result = spawnSync(
      process.execPath,
      ['.github/workflows/explain-shard-selection-run.mts'],
      {
        encoding: 'utf8',
        env: { ...process.env, EXPLAIN_DIFF_BASE: '' },
      },
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Missing or invalid EXPLAIN diff base')
    expect(result.stdout).toBe('')
  })

  it.each([
    ['skipped', 'skipped', 'skipped', 0],
    ['success', 'success', 'success', 0],
    ['success', 'skipped', 'skipped', 1],
    ['success', 'failure', 'skipped', 1],
    ['success', 'cancelled', 'skipped', 1],
    ['success', 'success', 'failure', 1],
    ['success', 'success', 'skipped', 1],
    ['skipped', 'failure', 'skipped', 1],
  ] as const)(
    'expects %s, receives seed result %s and shard result %s, and exits %s',
    (expected, seed, shards, status) => {
      const result = spawnSync('bash', ['-e', '-c', gate.steps![0]!.run!], {
        env: {
          ...process.env,
          EXPECTED_RESULT: expected,
          SEED_RESULT: seed,
          SHARD_RESULT: shards,
        },
      })
      expect(result.status).toBe(status)
    },
  )
})

describe('explain-analyze gate artifact download', () => {
  it.each([
    ['', EXPLAIN_SHARDS],
    ['["posts-moderation","partition"]', ['posts-moderation', 'partition']],
  ])('waits for exactly the artifacts the shard matrix uploads for plan %j', (plan, expected) => {
    const seed = workflow.jobs['seed-explain']
    const capture = workflow.jobs['explain-analyze']
    const seedStep = seed?.steps?.find(step => step.id === 'shards')
    const download = gate.steps?.find(step => step.with?.pattern === 'explain-analyze-results-*')

    expect(capture?.strategy?.matrix.shard).toContain('needs.seed-explain.outputs.shards')
    expect(download?.with?.['expected-names']).toBe(
      '${{ needs.seed-explain.outputs.artifact-names }}',
    )
    expect(seed?.outputs).toMatchObject({
      shards: '${{ steps.shards.outputs.shards }}',
      'artifact-names': '${{ steps.shards.outputs.artifact-names }}',
    })
    expect(seedStep?.env?.['EXPLAIN_SELECTED_SHARDS']).toBe('${{ inputs.selected_shards }}')
    const script = seedStep?.run?.split(' ')[1]
    if (!script) throw new Error('Missing seed job domain registry command')
    const [matrixLine, artifactsLine] = execFileSync(process.execPath, [script], {
      encoding: 'utf8',
      env: { ...process.env, EXPLAIN_SELECTED_SHARDS: plan },
    })
      .trim()
      .split('\n')
    const shards = JSON.parse(matrixLine?.slice('shards='.length) ?? 'null') as string[]
    expect(shards).toEqual(expected)
    const artifactName = capture?.steps?.find(step => step.with?.name?.includes('matrix.shard'))
      ?.with?.name
    expect(artifactsLine?.slice('artifact-names='.length).split(' ')).toEqual(
      shards.map(shard => artifactName?.replace('${{ matrix.shard }}', shard)),
    )
  })
})
