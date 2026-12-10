import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { parse } from 'yaml'

import { trackedFiles } from './tracked-files.mts'
import type { OpsWorkflowStep } from './workflow-ops-policy.mts'

type CheckoutStep = OpsWorkflowStep & {
  'continue-on-error'?: boolean
  'timeout-minutes'?: number
}

type CheckoutDocument = {
  jobs?: Record<string, { steps?: CheckoutStep[] }>
  runs?: { steps?: CheckoutStep[] }
}

// The cleanup job reads main history to decide which images are still reachable.
const fullHistoryPath = '.github/workflows/ghcr-cleanup.yml'
const unretried = new Set([
  fullHistoryPath,
  '.github/workflows/publish-backend-images.yml',
  '.github/workflows/publish-web-images.yml',
  '.github/workflows/tests-playwright-credentialed.yml',
])

function isCheckout(step: CheckoutStep): boolean {
  return step.uses?.startsWith('actions/checkout@') === true
}

export function checkWorkflowCheckoutPolicy(
  root: string,
  paths = trackedFiles(root, ['.github/workflows', '.github/actions']),
): string[] {
  const violations: string[] = []
  let checkoutCount = 0
  let fullHistoryFound = false
  for (const path of paths) {
    if (!/\.ya?ml$/u.test(path)) continue
    const doc = parse(readFileSync(join(root, path), 'utf8')) as CheckoutDocument
    const jobs = Object.entries(doc.jobs ?? {})
    const checkouts = [
      ...jobs.flatMap(([, job]) => job.steps ?? []),
      ...(doc.runs?.steps ?? []),
    ].filter(isCheckout)
    checkoutCount += checkouts.length
    for (const step of checkouts) {
      const depth = step.with?.['fetch-depth']
      if (depth !== 0 && depth !== '0') continue
      if (path !== fullHistoryPath) {
        violations.push(`${path} must use a shallow checkout`)
        continue
      }
      fullHistoryFound = true
      if (step.with?.filter !== 'tree:0' || step.with?.['persist-credentials'] !== false) {
        violations.push(`${path} must fetch commits only and disable credential persistence`)
      }
    }

    if (!path.startsWith('.github/workflows/') || unretried.has(path)) continue
    for (const [id, job] of jobs) {
      const steps = job.steps ?? []
      // The tsconfig gate ignores tsc steps following a continue-on-error step.
      if (steps.some(step => step.run?.includes('tsc --noEmit'))) continue
      for (const [index, step] of steps.entries()) {
        if (!isCheckout(step) || step.if) continue
        const retry = steps[index + 1]
        if (
          step['continue-on-error'] !== true ||
          typeof step['timeout-minutes'] !== 'number' ||
          retry === undefined ||
          retry.uses !== step.uses ||
          !isDeepStrictEqual(retry.with, step.with) ||
          retry.if !== `steps.${step.id}.outcome != 'success'` ||
          retry['timeout-minutes'] !== step['timeout-minutes'] ||
          retry['continue-on-error'] !== undefined
        ) {
          violations.push(`${path}#${id} must retry checkout step ${index + 1} once on failure`)
        }
      }
    }
  }
  if (checkoutCount <= 30) violations.push('Expected more than 30 tracked checkout steps')
  if (!fullHistoryFound) violations.push(`${fullHistoryPath} must check out the full main history`)
  return violations
}
