import { execFileSync } from 'node:child_process'

import { markerContext, markerDescription, type GitHubReads, type Run } from './decide.mts'

function gh(args: string[]): string {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 32 * 1024 * 1024,
  })
}

function tsv(out: string): string[][] {
  return out
    .split('\n')
    .filter(Boolean)
    .map(line => line.split('\t'))
}

export function githubReads(repository: string): GitHubReads {
  const runsCache = new Map<string, Run[]>()
  const jobsCache = new Map<string, Map<string, string | null>>()
  return {
    runs(workflowFile) {
      const cached = runsCache.get(workflowFile)
      if (cached) return cached
      const out = gh([
        'api',
        '-X',
        'GET',
        `repos/${repository}/actions/workflows/${workflowFile}/runs`,
        '-f',
        'branch=main',
        '-f',
        'event=push',
        '-F',
        'per_page=50',
        '--jq',
        '.workflow_runs[] | [.id, .run_attempt, .head_sha, .status, .conclusion] | @tsv',
      ])
      const runs = tsv(out).map(([id, attempt, headSha, status, conclusion]) => ({
        id: id ?? '',
        attempt: attempt ?? '',
        headSha: headSha ?? '',
        status: status ?? '',
        conclusion: conclusion || null,
      }))
      runsCache.set(workflowFile, runs)
      return runs
    },
    jobs(runId, scope) {
      const key = `${scope}:${runId}`
      const cached = jobsCache.get(key)
      if (cached) return cached
      const out = gh([
        'api',
        '--paginate',
        '-X',
        'GET',
        `repos/${repository}/actions/runs/${runId}/jobs`,
        '-f',
        `filter=${scope}`,
        '-F',
        'per_page=100',
        '--jq',
        '.jobs[] | [.name, .conclusion] | @tsv',
      ])
      const jobs = new Map<string, string | null>()
      for (const [name, conclusion] of tsv(out)) {
        // Any successful attempt of a job counts, whatever order the attempts are listed in.
        if (jobs.get(name ?? '') !== 'success') jobs.set(name ?? '', conclusion || null)
      }
      jobsCache.set(key, jobs)
      return jobs
    },
    isAncestorOrSame(base, head) {
      if (base === head) return true
      const status = gh([
        'api',
        `repos/${repository}/compare/${base}...${head}`,
        '--jq',
        '.status',
      ]).trim()
      return status === 'ahead' || status === 'identical'
    },
    dispatched(area, run) {
      const out = gh([
        'api',
        '-X',
        'GET',
        `repos/${repository}/commits/${run.headSha}/statuses`,
        '-F',
        'per_page=100',
        '--jq',
        '.[] | select(.state == "success") | [.context, .description] | @tsv',
      ])
      const marker = `${markerContext(area)}\t${markerDescription(run)}`
      return out.split('\n').includes(marker)
    },
  }
}
