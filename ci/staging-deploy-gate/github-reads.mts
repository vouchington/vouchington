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
    jobs(runId) {
      const cached = jobsCache.get(runId)
      if (cached) return cached
      const out = gh([
        'api',
        '--paginate',
        '-X',
        'GET',
        `repos/${repository}/actions/runs/${runId}/jobs`,
        '-f',
        'filter=all',
        '-F',
        'per_page=100',
        '--jq',
        '.jobs[] | [.name, .run_attempt, .conclusion] | @tsv',
      ])
      // A job's newest attempt wins: a rerun of failed jobs leaves a job that passed on its
      // earlier attempt, and a rerun that did repeat a job replaces its old result.
      const newest = new Map<string, { attempt: number; conclusion: string | null }>()
      for (const [name = '', attempt = '0', conclusion] of tsv(out)) {
        const seen = newest.get(name)
        if (!seen || Number(attempt) > seen.attempt) {
          newest.set(name, { attempt: Number(attempt), conclusion: conclusion || null })
        }
      }
      const jobs = new Map([...newest].map(([name, { conclusion }]) => [name, conclusion]))
      jobsCache.set(runId, jobs)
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
