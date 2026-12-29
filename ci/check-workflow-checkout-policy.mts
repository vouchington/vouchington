import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { parse } from 'yaml'

import type { WorkflowInventory } from './workflow-inventory.mts'
import type { OpsWorkflow, OpsWorkflowStep } from './workflow-ops-policy.mts'

// The cleanup job reads main history to decide which images are still reachable.
const fullHistoryPath = '.github/workflows/ghcr-cleanup.yml'
const unretried = new Set([
  fullHistoryPath,
  '.github/workflows/publish-backend-images.yml',
  '.github/workflows/publish-web-images.yml',
  '.github/workflows/tests-playwright-credentialed.yml',
])

function isCheckout(step: OpsWorkflowStep): boolean {
  return step.uses?.startsWith('actions/checkout@') === true
}

// Only workflows have a shared env. A job or step can shadow either value.
function checkoutTransferViolations(path: string, workflow: OpsWorkflow | undefined): string[] {
  if (!workflow) return []
  for (const job of Object.values(workflow.jobs ?? {})) {
    for (const step of job.steps ?? []) {
      if (!isCheckout(step)) continue
      const env = { ...workflow.env, ...job.env, ...step.env }
      if (env.GIT_HTTP_LOW_SPEED_LIMIT !== '1000' || env.GIT_HTTP_LOW_SPEED_TIME !== '15') {
        return [`${path} must set GIT_HTTP_LOW_SPEED_LIMIT=1000 and GIT_HTTP_LOW_SPEED_TIME=15`]
      }
    }
  }
  return []
}

export function checkWorkflowCheckoutPolicy(
  root: string,
  { trackedWorkflowPaths, documents }: WorkflowInventory,
  actionPaths: readonly string[],
): string[] {
  const violations: string[] = []
  let checkoutCount = 0
  let fullHistoryFound = false
  for (const path of [...actionPaths, ...trackedWorkflowPaths]) {
    if (!/\.ya?ml$/u.test(path)) continue
    // Checkout also covers composite actions and YAML nested below the workflow directory.
    const doc = Object.hasOwn(documents, path)
      ? documents[path]!
      : (parse(readFileSync(join(root, path), 'utf8')) as OpsWorkflow)
    const jobs = Object.entries(doc.jobs ?? {})
    const checkouts = [
      ...jobs.flatMap(([, job]) => job.steps ?? []),
      ...(doc.runs?.steps ?? []),
    ].filter(isCheckout)
    checkoutCount += checkouts.length
    violations.push(...checkoutTransferViolations(path, documents[path]))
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
