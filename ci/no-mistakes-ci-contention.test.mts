import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { onTestFinished, describe, expect, it } from 'vitest'

import { checkNoMistakesTestPolicy } from './check-no-mistakes-test-policy.mts'
import {
  makeNoMistakesPolicyFixture,
  malformedWorkflow,
  staticAnalysisWorkflow,
  unrelatedWorkflows,
  workflowWithDuplicate,
  workflowWithWrongOrder,
} from './test-helpers/no-mistakes-test-policy-fixtures.mts'

function fixture(options: Parameters<typeof makeNoMistakesPolicyFixture>[0] = {}) {
  const input = makeNoMistakesPolicyFixture(options)
  onTestFinished(() => rmSync(input.root, { force: true, recursive: true }))
  return input
}

describe('no-mistakes CI contention policy', () => {
  it('accepts the ordered static and backend analysis commands', () => {
    const input = fixture({ otherWorkflows: unrelatedWorkflows })
    expect(checkNoMistakesTestPolicy(input)).toEqual([])
  })

  it('rejects duplicate or reordered live workflow commands from parsed YAML', () => {
    const duplicate = fixture({ workflow: workflowWithDuplicate })
    expect(checkNoMistakesTestPolicy(duplicate)).toEqual([
      expect.stringContaining('"job":"extra","command":"pnpm run no-mistakes"'),
    ])

    const reordered = fixture({ workflow: workflowWithWrongOrder })
    expect(checkNoMistakesTestPolicy(reordered)).toEqual([
      expect.stringContaining('ordered static and backend analysis contract'),
    ])
  })

  it('fails when the live command moves to another workflow', () => {
    const input = fixture({
      workflow: staticAnalysisWorkflow.replace(
        '      - run: node ci/check-live-workflow-topology.mts\n',
        '',
      ),
      otherWorkflows: {
        '.github/workflows/extra.yml':
          'jobs:\n  audit:\n    steps:\n      - run: node ci/check-live-workflow-topology.mts\n',
      },
    })
    expect(checkNoMistakesTestPolicy(input)).toEqual([
      expect.stringContaining('"path":".github/workflows/extra.yml"'),
    ])
  })

  it('ignores unrelated YAML keys and reports a changed no-mistakes command', () => {
    const input = fixture()
    writeFileSync(
      join(input.root, '.github/workflows/static-code-analysis.yml'),
      `${staticAnalysisWorkflow}env:\n  MESSAGE: no-mistakes\n`,
    )
    expect(checkNoMistakesTestPolicy(input)).toEqual([])

    writeFileSync(
      join(input.root, '.github/workflows/static-code-analysis.yml'),
      staticAnalysisWorkflow.replace(
        'check --skip requires:schemaCatalogPath',
        'check --tsconfig other.json',
      ),
    )
    expect(checkNoMistakesTestPolicy(input)).toEqual([
      expect.stringContaining('check --tsconfig other.json'),
    ])
  })

  it('fails closed with a path and code for missing declared policy inputs', () => {
    const workflow = fixture()
    rmSync(join(workflow.root, '.github/workflows/static-code-analysis.yml'))
    expect(() => checkNoMistakesTestPolicy(workflow)).toThrow(
      expect.objectContaining({
        name: 'PolicyInputError',
        code: 'READ_FAILED',
        path: '.github/workflows/static-code-analysis.yml',
      }),
    )
  })

  it('fails closed with the workflow path when YAML is malformed', () => {
    const input = fixture({ workflow: malformedWorkflow })
    expect(() => checkNoMistakesTestPolicy(input)).toThrow(
      expect.objectContaining({
        name: 'PolicyInputError',
        code: 'INVALID_YAML',
        path: '.github/workflows/static-code-analysis.yml',
      }),
    )
  })
})
