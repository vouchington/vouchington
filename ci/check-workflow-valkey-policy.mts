import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { WorkflowInventory } from './workflow-inventory.mts'

export function checkWorkflowValkeyPolicy(
  root: string,
  { paths, documents }: WorkflowInventory,
): string[] {
  const violations: string[] = []
  const localSetup = readFileSync(join(root, 'dev/initialize'), 'utf8')
  const localImages = new Set(
    Array.from(
      localSetup.matchAll(/ghcr\.io\/vouchington\/dependency-valkey:[^\s'"\\)]+/gu),
      ([image]) => image,
    ),
  )
  const [sharedImage] = localImages
  if (
    localImages.size !== 1 ||
    !/^ghcr\.io\/vouchington\/dependency-valkey:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/u.test(
      sharedImage,
    )
  ) {
    violations.push('dev/initialize must use one digest-pinned Valkey reference')
  }
  const serviceWorkflows = new Set<string>()
  let serviceJobs = 0
  for (const path of paths) {
    const { jobs } = documents[path]!
    for (const [id, job] of Object.entries(jobs ?? {})) {
      const steps = job.steps ?? []
      const label = `${path}#${id}`
      if (steps.some(step => step.uses === './.github/actions/start-valkey')) {
        violations.push(`${label} must start Valkey as a job service`)
      }
      if (
        steps.some(
          step => step.env?.VALKEY_IMAGE !== undefined && step.env.VALKEY_IMAGE !== sharedImage,
        )
      ) {
        violations.push(`${label} must use the shared digest-pinned Valkey image in VALKEY_IMAGE`)
      }
      const configuresValkey = steps.some(
        step => step.uses === './.github/actions/configure-valkey',
      )
      const service = job.services?.valkey
      const prePullService = job.services?.['valkey-image']
      const privateCache = job.services?.['platform-stats-valkey']
      if (privateCache !== undefined) {
        serviceWorkflows.add(path)
        const onBudgetShard = `\${{ needs.prep.outputs.budget-shard == matrix.shard && '${sharedImage}' || '' }}`
        if (privateCache.image !== onBudgetShard) {
          violations.push(
            `${label} must use the shared digest-pinned Valkey image on the budget shard`,
          )
        }
      }
      const images: unknown[] = []
      if (service !== undefined || configuresValkey) images.push(service?.image)
      if (prePullService !== undefined) images.push(prePullService?.image)
      if (images.length > 0) {
        serviceWorkflows.add(path)
        if (images.some(image => typeof image !== 'string' || image !== sharedImage)) {
          violations.push(`${label} must use the shared digest-pinned Valkey image`)
        }
      }
      if (!configuresValkey) continue
      serviceJobs++
      if (service?.ports?.length !== 1 || service.ports[0] !== 6379) {
        violations.push(`${label} must publish Valkey on a dynamically assigned host port`)
      }
      const options = service?.options ?? ''
      for (const setting of [
        '--log-driver none',
        '--health-cmd "valkey-cli ping"',
        '--tmpfs /data:rw,size=64m',
      ]) {
        if (!options.includes(setting)) violations.push(`${label} Valkey service needs ${setting}`)
      }
      const diagnostics = steps.filter(step => step.uses === './.github/actions/valkey-info')
      const [info] = diagnostics
      if (
        diagnostics.length !== 1 ||
        typeof info?.if !== 'string' ||
        !/^(failure\(\)|\$\{\{ failure\(\))/u.test(info.if) ||
        info.with?.container !== '${{ job.services.valkey.id }}'
      ) {
        violations.push(`${label} must print service diagnostics once, only on failure`)
      }
    }
  }

  if (serviceJobs === 0) violations.push('No tracked workflow jobs configure the Valkey service')
  if (serviceWorkflows.size < 2) {
    violations.push('Expected multiple workflows to share one digest-pinned Valkey reference')
  }
  return violations
}
