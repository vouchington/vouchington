type ToolingProjectPolicy = {
  environmentPolicy: 'isolated' | 'worktree-db'
  runInToolingTest: boolean
  runInToolingWorkflow: boolean
  runInDedicatedToolingWorkflow: boolean
}

export const isolatedSetupFile = './test-helpers/vitest.setup.tooling-isolated-env.mts'
export const worktreeDbSetupFile = './test-helpers/vitest.setup.tooling-worktree-env.mts'

export const toolingProjectPolicies = {
  'dev-tools': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    // CI runs dev-tools in its own bun test step (tests-tooling.yml, test-helpers/bun-test/run.mts).
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
  'static-analysis-tools': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    // CI runs static-analysis-tools in its own bun test step (tests-tooling.yml, test-helpers/bun-test/run.mts).
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
  'static-analysis-ast-grep': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    runInToolingWorkflow: true,
    runInDedicatedToolingWorkflow: false,
  },
  'ci-tools': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    // CI runs ci-tools in its own bun test step (tests-tooling.yml, test-helpers/bun-test/run.mts).
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
  'github-actions': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    // CI runs github-actions in its own bun test step (tests-tooling.yml, test-helpers/bun-test/run.mts).
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
  'git-hooks': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    // CI runs git-hooks in its own bun test step (tests-tooling.yml, test-helpers/bun-test/run.mts).
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
  'playwright-helpers': {
    environmentPolicy: 'worktree-db',
    runInToolingTest: true,
    // CI runs playwright-helpers in its own bun test step (tests-tooling.yml, test-helpers/bun-test/run.mts).
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
  'i18n-extract-codemod': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    // CI runs i18n-extract-codemod in its own bun test step (tests-tooling.yml, test-helpers/bun-test/run.mts).
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
  'i18n-route-bounds': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
  'docker-deploy': {
    environmentPolicy: 'isolated',
    runInToolingTest: true,
    // CI runs docker-deploy in its own bun test step (tests-tooling.yml, test-helpers/bun-test/run.mts).
    runInToolingWorkflow: false,
    runInDedicatedToolingWorkflow: true,
  },
} as const satisfies Record<string, ToolingProjectPolicy>

export type ToolingProjectName = keyof typeof toolingProjectPolicies
