import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { parse as load } from 'yaml'
import { suites } from '../../test-helpers/bun-test/suites.mts'
import { VITEST_OWNERSHIP } from '../../ci/vitest/project-ownership.mts'
import { projectToJob, shardedJobPolicies } from '../../ci/vitest/project-ownership-registry.mts'
import {
  dedicatedToolingWorkflowProjectNames,
  toolingWorkflowProjectNames,
} from '../../test-helpers/vitest-config/tooling-project-registry.mts'
import { shellLogicalLines } from '../../ci/workflow-shell-policy.mts'
import { workflowStepScript } from '../../ci/workflow-step-script.mts'

// Validates the model in ci/vitest/project-ownership.mts against the real `--project` commands in
// .github/workflows/tests-*.yml / storybook.yml, across all four invocation forms. See
// project-ownership.mts's header for the three surfaces this keeps in parity.

function workflowFile(name: string): string {
  return readFileSync(`.github/workflows/${name}`, 'utf8')
}

function workflowRunScripts(name: string): string[] {
  const workflow = load(workflowFile(name)) as {
    jobs?: Record<string, { steps?: Array<{ run?: string }> }>
  }
  return Object.values(workflow.jobs ?? {}).flatMap(job =>
    (job.steps ?? []).flatMap(step => (step.run ? [workflowStepScript(step.run)] : [])),
  )
}

// Match whole Bun commands against registered projects. Unknown commands must fail even when
// every expected project also runs, so an extra invocation cannot slip through unnoticed.
const bunRunner = 'test-helpers/bun-test/run.mts'
const budgetRunner = 'test-helpers/bun-test/platform-stats.mts'
const budgetProject = 'backend-platform-stats-cache'
const bunCommands = new Map<string, string>()
for (const project of Object.keys(projectToJob())) {
  if (project === budgetProject) {
    bunCommands.set(
      `bun --no-env-file ${budgetRunner} --batch "coverage-bun/$project" --workers 1 "\${coverage_args[@]}" || status=$?`,
      project,
    )
    continue
  }
  const command = `bun --no-env-file ${bunRunner} ${project}`
  if (projectToJob()[project] === 'test-backend-unit') {
    bunCommands.set(`run_backend_bun ${command} || exit $?`, project)
    continue
  }
  // The schema suite runs serially under a process-group deadline.
  if (project === 'backend-postgres-schema') {
    bunCommands.set(
      `run_vitest_with_selection env VITEST_MAX_WORKERS=1 python3 "$GITHUB_WORKSPACE/node_modules/vouchington-tooling/scripts/run-bounded.py" 120 ${command}`,
      project,
    )
    continue
  }
  if (project === 'web-integration') {
    bunCommands.set(
      `run_vitest_with_selection python3 node_modules/vouchington-tooling/scripts/run-bounded.py "$((budget < 210 ? budget : 210))" ./ci/with-node-test-options ${command}`,
      project,
    )
    continue
  }
  // Project names can contain slashes. Reports are flat files in the JUnit artifact.
  const reportName = project.replaceAll('/', '-')
  const reports = `--junit ${reportName}-bun-test-report.junit.xml \${COVERAGE_DIR:+--coverage-dir "$COVERAGE_DIR"}`
  for (const invocation of [command, `run_vitest_with_selection ${command}`]) {
    bunCommands.set(invocation, project)
    bunCommands.set(`${invocation} ${reports}`, project)
  }
}

// Extracts every `--project <name>` token from physical lines that actually invoke `vitest run` —
// deliberately excludes `tsc --noEmit --project <path>/tsconfig.json` steps (present in
// tests-lambdas.yml, tests-backend-modules.yml, tests-cloudflare-worker.yml), which share the
// `--project` flag name but are a different tool's step entirely.
function literalProjectsInvokedBy(workflowFileName: string): Set<string> {
  const projects = new Set<string>()
  for (const script of workflowRunScripts(workflowFileName)) {
    for (const line of shellLogicalLines(script)) {
      if (line.trim() === `files=$(bun --no-env-file ${budgetRunner} --list) || exit 1`) continue
      if (line.includes(bunRunner) || line.includes(budgetRunner)) {
        const project = bunCommands.get(line.trim())
        if (!project) throw new Error(`${workflowFileName}: unexpected Bun command: ${line}`)
        projects.add(project)
      }
      if (!line.includes('vitest run')) continue
      for (const match of line.matchAll(/--project[ =]([^\s]+)/g)) projects.add(match[1])
    }
  }
  return projects
}

function modelProjectNames(job: (typeof VITEST_OWNERSHIP)[number]): Set<string> {
  return new Set(job.projects.map(project => project.project))
}

function requireJob(
  invocation: (typeof VITEST_OWNERSHIP)[number]['invocation'],
): (typeof VITEST_OWNERSHIP)[number] {
  const job = VITEST_OWNERSHIP.find(candidate => candidate.invocation === invocation)
  if (!job) throw new Error(`No job with invocation "${invocation}" is registered`)
  return job
}

function requireOrchestratorJob(orchestratorJob: string): (typeof VITEST_OWNERSHIP)[number] {
  const job = VITEST_OWNERSHIP.find(candidate => candidate.orchestratorJob === orchestratorJob)
  if (!job) throw new Error(`No job with orchestratorJob "${orchestratorJob}" is registered`)
  return job
}

describe('Vitest project ownership <-> workflow --project commands', () => {
  const literalJobs = VITEST_OWNERSHIP.filter(job => job.invocation === 'literal')

  it('selects every planned Bun project when its shared runner or preload changes', () => {
    const planned = new Set<string>()
    for (const { workflow } of VITEST_OWNERSHIP) {
      for (const script of workflowRunScripts(workflow)) {
        for (const line of shellLogicalLines(script)) {
          const command = line.trim()
          const project = bunCommands.get(command)
          if (
            project &&
            (command.startsWith('run_vitest_with_selection ') ||
              command.startsWith('run_backend_bun '))
          )
            planned.add(project)
        }
      }
    }
    const config = load(readFileSync('.no-mistakes/testPlan/default.yml', 'utf8')) as {
      vitest: { fullSuiteTriggers: { triggers: { paths: string[]; targets?: string[] }[] } }
    }
    expect(planned.size).toBeGreaterThan(0)
    for (const file of [
      bunRunner,
      'test-helpers/bun-test/preload.mts',
      'test-helpers/bun-test/suites.mts',
    ]) {
      const selectedProjects = config.vitest.fullSuiteTriggers.triggers.flatMap(
        ({ paths, targets }) => (paths.includes(file) ? (targets ?? []) : []),
      )
      const expected = [...planned]
      if (file === 'test-helpers/bun-test/preload.mts')
        expected.push(budgetProject, 'backend-data-stores')
      expect(selectedProjects.toSorted()).toEqual(expected.toSorted())
    }
  })

  it.each(literalJobs.map(job => [job.orchestratorJob, job] as const))(
    '%s: workflow --project tokens match the model exactly',
    (_orchestratorJob, job) => {
      const actual = [...literalProjectsInvokedBy(job.workflow)].toSorted()
      expect(actual).toEqual([...modelProjectNames(job)].toSorted())
    },
  )

  it("storybook: literal --project tokens match the model's projects", () => {
    const job = requireJob('storybook')
    const literalProjects = modelProjectNames(job)
    const actual = [...literalProjectsInvokedBy(job.workflow)].toSorted()
    expect(actual).toEqual([...literalProjects].toSorted())
  })

  it('tooling: routes regular projects through the central registry and isolates route bounds', () => {
    const job = requireJob('tooling-registry')
    expect(workflowFile(job.workflow)).toContain('tooling-test-runner.mts --workflow-projects')
    expect([...modelProjectNames(job)].toSorted()).toEqual(
      [...toolingWorkflowProjectNames].toSorted(),
    )
    expect([...literalProjectsInvokedBy(job.workflow)].toSorted()).toEqual(
      [...dedicatedToolingWorkflowProjectNames].toSorted(),
    )
  })

  it('portability: routes through the central group runner, not a literal --project list', () => {
    const job = requireJob('portability-group')
    expect(workflowFile(job.workflow)).toContain('node ci/run-bun-portability.mts')
    expect(literalProjectsInvokedBy(job.workflow).size).toBe(0)
    expect(job.projects.length).toBeGreaterThan(0)
    for (const project of modelProjectNames(job)) {
      expect(suites[project]).toMatchObject({ bail: 3, isolate: false, timeoutMs: 5_000 })
    }
  })

  it.each(Object.entries(shardedJobPolicies()))(
    '%s: workflow resolves the matrix total before constructing it',
    orchestratorJob => {
      const workflow = workflowFile(requireOrchestratorJob(orchestratorJob).workflow)
      expect(workflow).toContain(`node ci/vitest/shard-total.mts ${orchestratorJob}`)
      expect(workflow).toContain('total: ${{ steps.shard-total.outputs.shard-total }}')
    },
  )

  it('has exactly one job per invocation form covered above, plus the literal jobs', () => {
    const nonLiteralForms = new Set(
      VITEST_OWNERSHIP.filter(job => job.invocation !== 'literal').map(job => job.invocation),
    )
    expect(nonLiteralForms).toEqual(new Set(['storybook', 'tooling-registry', 'portability-group']))
  })
})
