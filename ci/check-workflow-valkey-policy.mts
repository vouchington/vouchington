import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parse } from 'yaml'

import { trackedFiles } from './tracked-files.mts'
import type { OpsWorkflowStep } from './workflow-ops-policy.mts'

type ValkeyWorkflow = {
  jobs?: Record<
    string,
    {
      services?: Record<string, { options?: string; ports?: unknown[] }>
      steps?: OpsWorkflowStep[]
    }
  >
}

function valkeyRefs(source: string): string[] {
  return Array.from(
    source.matchAll(/ghcr\.io\/vouchington\/dependency-valkey:([^\s'"\\)]+)/gu),
    ([, ref]) => ref,
  )
}

export function checkWorkflowValkeyPolicy(root: string): string[] {
  const violations: string[] = []
  const workflowRefs = new Map<string, string[]>()
  let serviceJobs = 0
  for (const path of trackedFiles(root, ['.github/workflows'])) {
    if (!/^\.github\/workflows\/[^/]+\.ya?ml$/u.test(path)) continue
    const source = readFileSync(join(root, path), 'utf8')
    const refs = valkeyRefs(source)
    if (refs.length > 0) workflowRefs.set(path, refs)
    const { jobs } = parse(source) as ValkeyWorkflow
    for (const [id, job] of Object.entries(jobs ?? {})) {
      const steps = job.steps ?? []
      const label = `${path}#${id}`
      if (steps.some(step => step.uses === './.github/actions/start-valkey')) {
        violations.push(`${label} must start Valkey as a job service`)
      }
      if (!steps.some(step => step.uses === './.github/actions/configure-valkey')) continue
      serviceJobs++
      const service = job.services?.valkey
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
  const refs = new Set([...workflowRefs.values()].flat())
  const [ref] = refs
  if (
    workflowRefs.size < 2 ||
    refs.size !== 1 ||
    !/^\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/u.test(ref)
  ) {
    violations.push('Expected multiple workflows to share one digest-pinned Valkey reference')
  } else {
    const localRefs = valkeyRefs(readFileSync(join(root, 'dev/initialize'), 'utf8'))
    if (localRefs.length === 0 || localRefs.some(localRef => localRef !== ref)) {
      violations.push('dev/initialize must use the shared workflow Valkey reference')
    }
  }
  return violations
}
