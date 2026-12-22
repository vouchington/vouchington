import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { checkNoMistakesTestPolicy } from '../check-no-mistakes-test-policy.mts'

type NoMistakesTestPolicyInput = Parameters<typeof checkNoMistakesTestPolicy>[0]

export const staticAnalysisWorkflow = `name: Static Code Analysis
on: workflow_call
jobs:
  no-mistakes:
    runs-on: ubuntu-latest
    steps:
      - run: pnpm exec no-mistakes --timeout 0 --lock-timeout 0 check --skip requires:schemaCatalogPath
      - run: node ci/check-no-mistakes-test-policy.mts
      - run: node ci/check-live-workflow-topology.mts
      - run: node ci/check-storybook-browser-optimize-deps.mts
`

const backendWorkflow = `jobs:
  no-mistakes-postgres:
    runs-on: ubuntu-latest
    steps:
      - run: pnpm exec no-mistakes --timeout 0 --lock-timeout 0 check --only requires:schemaCatalogPath
`

export const malformedWorkflow = 'jobs: [unterminated\n'

export const workflowWithDuplicate = `${staticAnalysisWorkflow}
  extra:
    runs-on: ubuntu-latest
    steps:
      - run: |
          echo before
          pnpm run no-mistakes
`

export const workflowWithWrongOrder = staticAnalysisWorkflow.replace(
  '      - run: pnpm exec no-mistakes --timeout 0 --lock-timeout 0 check --skip requires:schemaCatalogPath\n      - run: node ci/check-no-mistakes-test-policy.mts\n      - run: node ci/check-live-workflow-topology.mts',
  '      - run: node ci/check-live-workflow-topology.mts\n      - run: node ci/check-no-mistakes-test-policy.mts\n      - run: pnpm exec no-mistakes --timeout 0 --lock-timeout 0 check --skip requires:schemaCatalogPath',
)

export const unrelatedWorkflows = {
  '.github/workflows/empty.yml': 'name: Empty\n',
  '.github/workflows/other.yml':
    'jobs:\n  empty:\n    runs-on: ubuntu-latest\n  unrelated:\n    steps:\n      - uses: ./local/action\n      - run: echo hello\n',
}

export function makeNoMistakesPolicyFixture({
  workflow = staticAnalysisWorkflow,
  otherWorkflows = {},
}: {
  workflow?: string
  otherWorkflows?: Record<string, string>
} = {}): NoMistakesTestPolicyInput {
  const root = mkdtempSync(join(tmpdir(), 'no-mistakes-test-policy-'))
  const workflowPaths = [
    '.github/workflows/backend-web.yml',
    '.github/workflows/static-code-analysis.yml',
    ...Object.keys(otherWorkflows),
  ]
  const files = {
    '.github/workflows/backend-web.yml': backendWorkflow,
    '.github/workflows/static-code-analysis.yml': workflow,
    ...otherWorkflows,
  }
  for (const [path, source] of Object.entries(files)) {
    const fullPath = join(root, path)
    mkdirSync(dirname(fullPath), { recursive: true })
    writeFileSync(fullPath, source)
  }
  return { root, workflowPaths }
}
