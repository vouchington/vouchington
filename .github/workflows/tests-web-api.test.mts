import { readFileSync } from 'node:fs'

import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

import { armLabel } from '../../ci/test-helpers/runner-policy.mts'

const parsedWorkflow = load(readFileSync('.github/workflows/tests-web-api.yml', 'utf8')) as {
  jobs?: Record<string, { 'runs-on'?: string }>
}

describe('web API workflow', () => {
  it('runs on the ARM runner label from the runner policy', () => {
    expect(armLabel).toBeDefined()
    expect(parsedWorkflow.jobs?.prep?.['runs-on']).toBe(armLabel)
    expect(parsedWorkflow.jobs?.['web-api-tests']?.['runs-on']).toBe(armLabel)
  })
})
