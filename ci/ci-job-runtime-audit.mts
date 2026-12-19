import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { ghSpawnEnv } from 'vouchington-tooling/gh-cli'

import {
  auditCiJobRuntime as auditPublished,
  violationOrder,
  type RuntimeJobResult,
  type GhApiExecutor,
  type RuntimeAuditOptions,
  type RuntimeAuditResult,
} from 'vouchington-tooling/gha-runtime-audit'

export const vouchingtonRuntimeAuditOptions: Omit<RuntimeAuditOptions, 'repository'> = {
  branch: 'main',
  workflows: [
    { name: 'Backend and Web', event: 'pull_request' },
    { name: 'Cloudflare Worker', event: 'pull_request' },
    { name: 'Lambdas', event: 'pull_request' },
    { name: 'Tooling', event: 'pull_request' },
  ],
  medianThresholdSeconds: 480,
}

type Workflow = {
  name: string
  jobs: Record<string, { name?: string; uses?: string }>
}

function readYaml(path: string): unknown {
  return parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))
}

type TimeoutOptions = { allow?: { job: string; maxMinutes: number }[] }

function timeoutOptions() {
  const rules = readYaml('.no-mistakes/rules/policies/github-actions.yml') as {
    rule: string
    options: TimeoutOptions
  }[]
  const policy = rules.find(rule => rule.rule === 'github-actions-job-timeouts')
  if (!policy) throw new Error('Missing github-actions-job-timeouts policy')
  return policy.options
}

// Only the unsplittable image builds in #8772 qualify. Test and setup timeouts
// provide execution headroom without changing their performance budgets.
function runtimeCaps({ allow = [] }: TimeoutOptions) {
  const caps = new Map<string, number>()
  if (allow.length === 0) return caps
  const seconds = new Map(allow.map(entry => [entry.job, entry.maxMinutes * 60]))
  const workflow = readYaml('.github/workflows/backend-web.yml') as Workflow
  for (const [id, job] of Object.entries(workflow.jobs)) {
    if (
      job.uses !== './.github/workflows/publish-backend-images.yml' &&
      job.uses !== './.github/workflows/publish-web-images.yml'
    )
      continue
    const path = job.uses.slice(2)
    const cap = seconds.get(`${path}#build`)
    if (cap === undefined) continue
    const build = (readYaml(path) as Workflow).jobs['build']
    if (build) caps.set(`${workflow.name} / ${job.name ?? id} / ${build.name ?? 'build'}`, cap)
  }
  return caps
}

export function applyRuntimeCaps(
  results: RuntimeJobResult[],
  options: TimeoutOptions = timeoutOptions(),
) {
  const caps = runtimeCaps(options)
  const jobs = results.map(job => {
    const cap = caps.get(job.key.replace(/ \([^)]*\)$/u, ''))
    if (cap === undefined) return job
    const reasons: RuntimeJobResult['reasons'] = []
    if (job.maximumSeconds >= cap) reasons.push('sample-at-or-above-hard-ceiling')
    return { ...job, hardCeilingSeconds: cap, reasons }
  })
  return { jobs, violations: jobs.filter(job => job.reasons.length > 0).toSorted(violationOrder) }
}

async function auditCiJobRuntime(
  execute: GhApiExecutor,
  repository: string,
): Promise<RuntimeAuditResult> {
  const audit = await auditPublished(execute, { repository, ...vouchingtonRuntimeAuditOptions })
  return { ...audit, ...applyRuntimeCaps(audit.jobs) }
}

async function main(): Promise<void> {
  const repository = process.env['GITHUB_REPOSITORY']
  if (!repository) throw new Error('GITHUB_REPOSITORY is required')
  const execute: GhApiExecutor = async request =>
    JSON.parse(
      execFileSync('gh', ['api', request.endpoint, '--jq', request.jq], {
        encoding: 'utf8',
        env: ghSpawnEnv(),
        maxBuffer: 16 * 1024 * 1024,
      }),
    ) as unknown
  process.stdout.write(`${JSON.stringify(await auditCiJobRuntime(execute, repository), null, 2)}\n`)
}

if (import.meta.main) await main()
