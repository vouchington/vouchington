import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

type WorkflowStep = {
  id?: string
  name?: string
  if?: string
  uses?: string
  'continue-on-error'?: boolean
  with?: Record<string, unknown>
}

const CHECKOUT_GUARD =
  "(steps.checkout-2.outcome == 'success' || steps.checkout-2-retry.outcome == 'success')"

const workflow = parse(readFileSync('.github/workflows/tests-playwright.yml', 'utf8')) as {
  jobs?: Record<string, { steps?: WorkflowStep[] }>
}
const steps = workflow.jobs?.['playwright-tests']?.steps ?? []

describe('tests-playwright.yml post-failure checkout guards', () => {
  it('assigns an id to the checkout retry step immediately after checkout-2', () => {
    const checkoutIndex = steps.findIndex(step => step.id === 'checkout-2')
    expect(checkoutIndex).toBeGreaterThanOrEqual(0)
    const retryStep = steps[checkoutIndex + 1]
    expect(retryStep).toMatchObject({
      id: 'checkout-2-retry',
      if: "steps.checkout-2.outcome != 'success'",
    })
  })

  it('guards post-failure local actions on a successful checkout', () => {
    const localPostSteps = steps.filter(
      step =>
        step.uses?.startsWith('./.github/actions/') === true &&
        typeof step.if === 'string' &&
        /failure\(\)|!cancelled\(\)|always\(\)/.test(step.if),
    )
    expect(localPostSteps.length).toBeGreaterThanOrEqual(2)
    for (const step of localPostSteps) {
      expect(step.if).toContain(CHECKOUT_GUARD)
    }

    const headroom = steps.find(
      step => step.name === 'Warn on tests and steps without timeout headroom',
    )
    expect(headroom).toMatchObject({
      uses: './.github/actions/timeout-headroom',
      if: `\${{ !cancelled() && ${CHECKOUT_GUARD} }}`,
      'continue-on-error': true,
    })

    const valkeyInfo = steps.find(step => step.uses === './.github/actions/valkey-info')
    expect(valkeyInfo).toMatchObject({
      if: `\${{ failure() && ${CHECKOUT_GUARD} }}`,
      with: { container: '${{ job.services.valkey.id }}' },
    })
  })

  it('guards failure and retry diagnostic artifact uploads while keeping JUnit retention', () => {
    for (const name of [
      'Upload Playwright test-results (traces, screenshots, videos)',
      'Upload wrangler logs',
      'Upload web and backend server logs',
    ]) {
      const step = steps.find(candidate => candidate.name === name)
      expect(step?.if).toBe(
        `\${{ !cancelled() && ${CHECKOUT_GUARD} && (failure() || steps.run-playwright.outputs.retried == 'true') }}`,
      )
    }

    const junitUpload = steps.find(step => step.name === 'Upload JUnit test results')
    expect(junitUpload?.if).toBe('${{ !cancelled() }}')
  })
})
