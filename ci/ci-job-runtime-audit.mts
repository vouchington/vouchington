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

function runtimeCaps() {
  const rules = readYaml('.no-mistakes/rules/policies/github-actions.yml') as {
    rule: string
    options: { allow: { job: string; maxMinutes: number }[] }
  }[]
  const policy = rules.find(rule => rule.rule === 'github-actions-job-timeouts')
  if (!policy) throw new Error('Missing github-actions-job-timeouts policy')
  const seconds = new Map(policy.options.allow.map(entry => [entry.job, entry.maxMinutes * 60]))
  const caps = new Map<string, number>()

  // GitHub prefixes reusable jobs with every caller's display name.
  function visit(path: string, caller?: string) {
    const workflow = readYaml(path) as Workflow
    for (const [id, job] of Object.entries(workflow.jobs)) {
      const key = [caller ?? workflow.name, job.name ?? id].join(' / ')
      const cap = seconds.get(`${path}#${id}`)
      if (cap !== undefined) caps.set(key, cap)
      if (job.uses?.startsWith('./.github/workflows/')) visit(job.uses.slice(2), key)
    }
  }
  for (const file of ['backend-web', 'cloudflare-worker', 'lambdas', 'tooling']) {
    visit(`.github/workflows/${file}.yml`)
  }
  return caps
}

export function applyRuntimeCaps(results: RuntimeJobResult[]) {
  const caps = runtimeCaps()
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
