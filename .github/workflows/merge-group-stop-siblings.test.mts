import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

type Step = {
  env?: Record<string, string>
  run?: string
  uses?: string
  'timeout-minutes'?: number
}
type Job = {
  if?: string
  needs?: string | string[]
  permissions?: Record<string, string>
  steps?: Step[]
  uses?: string
  'continue-on-error'?: unknown
}
type Workflow = { on?: Record<string, unknown>; jobs?: Record<string, Job> }

const read = (path: string): Workflow => load(readFileSync(path, 'utf8')) as Workflow
const needsOf = (job: Job) => [job.needs ?? []].flat()
const areaGates = ['static', 'backend', 'web', 'cloudflare-worker', 'lambdas', 'tooling']
const gateFile = (gate: string) =>
  `.github/workflows/${gate === 'backend' || gate === 'web' ? 'backend-web' : gate}.yml`
const gateWorkflow = (gate: string) => read(gateFile(gate))
const reachable = (job: Job): Job[] =>
  job.uses?.startsWith('./')
    ? Object.values(read(job.uses.slice(2)).jobs ?? {}).flatMap(reachable)
    : [job]

describe('Static failure cancels the sibling required workflows', () => {
  // The workflows owning every required area gate except static, deduplicated.
  const siblings = [...new Set(areaGates.filter(gate => gate !== 'static').map(gateFile))]
  const job = read('.github/workflows/static.yml').jobs?.['stop-sibling-workflows']
  const step = job?.steps?.[0]
  // The gh filter lives in an env value so the run script stays short.
  const script = `${step?.env?.SIBLINGS ?? ''}\n${step?.run ?? ''}`

  it('runs only when static-code-analysis failed on a merge group', () => {
    expect(needsOf(job!)).toEqual(['static-code-analysis'])
    expect(job?.if).toBe(
      "${{ failure() && needs.static-code-analysis.result == 'failure' && github.event_name == 'merge_group' }}",
    )
    expect(job?.['continue-on-error']).toBeUndefined()
  })

  it('finishes before static cancels its own run, so the self-cancel cannot kill it', () => {
    const selfCancel = read('.github/workflows/static.yml').jobs?.['cancel-static-code-analysis']
    expect(needsOf(selfCancel!)).toContain('stop-sibling-workflows')
    expect(selfCancel?.if).toContain('failure()')
  })

  it('is the only static job with a write token, and checks out and runs no repository code', () => {
    expect(job?.permissions).toEqual({ actions: 'write' })
    expect(job?.steps).toHaveLength(1)
    expect(job?.steps?.[0]?.uses).toBeUndefined()
    expect(job?.steps?.[0]?.['timeout-minutes']).toBeGreaterThan(0)
    const others = Object.entries(read('.github/workflows/static.yml').jobs ?? {}).filter(
      ([id, other]) =>
        !id.startsWith('cancel-') &&
        id !== 'stop-sibling-workflows' &&
        [other, ...reachable(other)].some(candidate => candidate.permissions?.actions === 'write'),
    )
    expect(others).toEqual([])
  })

  it('targets the exact merge-group SHA and ref through environment values, not the pull-request context', () => {
    const env = job?.steps?.[0]?.env
    expect(env).toMatchObject({
      GH_TOKEN: '${{ github.token }}',
      HEAD_SHA: '${{ github.event.merge_group.head_sha }}',
      HEAD_BRANCH: '${{ github.event.merge_group.head_ref }}',
      RUN_ID: '${{ github.run_id }}',
    })
    expect(step?.run).not.toContain('${{')
    expect(script).toContain('event=merge_group&head_sha=$HEAD_SHA')
    expect(script).toContain('.head_sha == env.HEAD_SHA')
    expect(script).toContain('.head_branch == (env.HEAD_BRANCH | ltrimstr("refs/heads/"))')
    expect(script).toContain('.id != (env.RUN_ID | tonumber)')
    // Only runs that can still finish are cancelled, and only through the per-run cancel route.
    expect(script).toContain('IN("queued", "in_progress", "waiting", "pending", "requested")')
    expect(script).toContain('POST "repos/$GH_REPO/actions/runs/$id/cancel"')
    expect(script).not.toContain('force-cancel')
  })

  it('names exactly the workflows owning the other required gates, each a merge-group workflow', () => {
    const named = [...script.matchAll(/"(\.github\/workflows\/[\w-]+\.yml)"/g)].map(m => m[1])
    expect(siblings).toHaveLength(4)
    expect(named.toSorted()).toEqual(siblings.toSorted())
    for (const gate of areaGates.filter(id => id !== 'static')) {
      const workflow = gateWorkflow(gate)
      expect([gate, workflow.jobs?.[gate] !== undefined]).toEqual([gate, true])
      expect([gate, Object.keys(workflow.on ?? {}).includes('merge_group')]).toEqual([gate, true])
    }
  })

  describe('run under bash -e with a stub gh', () => {
    const headSha = 'a'.repeat(40)
    const headRef = 'refs/heads/gh-readonly-queue/main/pr-1-aaaa'
    const branch = 'gh-readonly-queue/main/pr-1-aaaa'
    const ownId = 100
    const run = (id: number, over: Record<string, unknown>) => ({
      id,
      event: 'merge_group',
      head_sha: headSha,
      head_branch: branch,
      status: 'queued',
      path: `.github/workflows/tooling.yml@refs/heads/${branch}`,
      ...over,
    })
    const fixture = {
      workflow_runs: [
        run(101, { path: `.github/workflows/backend-web.yml@refs/heads/${branch}` }),
        run(102, { status: 'in_progress' }),
        run(103, { status: 'completed', path: '.github/workflows/lambdas.yml@x' }),
        run(104, { head_sha: 'b'.repeat(40), path: '.github/workflows/cloudflare-worker.yml@x' }),
        run(105, { head_branch: 'gh-readonly-queue/main/pr-2-bbbb' }),
        run(106, { event: 'push' }),
        run(107, { path: '.github/workflows/static.yml@x' }),
        run(ownId, { status: 'in_progress', path: '.github/workflows/backend-web.yml@x' }),
        run(109, { status: 'waiting', path: '.github/workflows/cloudflare-worker.yml@x' }),
      ],
    }
    const expectedIds = [101, 102, 109]

    const execute = (cancel: { code403?: number; all409?: boolean }) => {
      const dir = mkdtempSync(join(tmpdir(), 'voucha-stop-siblings-'))
      try {
        writeFileSync(join(dir, 'runs.json'), JSON.stringify(fixture))
        writeFileSync(join(dir, 'script.sh'), step?.run ?? '')
        writeFileSync(
          join(dir, 'gh'),
          `#!/usr/bin/env bash
if [[ "$*" == *"--method POST"* ]]; then
  id=$(basename "$(dirname "$4")")
  echo "$id" >> "$STUB_DIR/cancelled"
  if [[ "$id" == "$CODE403" ]]; then echo "gh: Forbidden (HTTP 403)" >&2; exit 1; fi
  if [[ -n "$ALL409" ]]; then echo "gh: Cannot cancel a workflow run that is completed. (HTTP 409)" >&2; exit 1; fi
  exit 0
fi
while [[ $# -gt 0 ]]; do [[ "$1" == "--jq" ]] && { jq -r "$2" "$STUB_DIR/runs.json" || exit 1; }; shift; done
`,
        )
        chmodSync(join(dir, 'gh'), 0o755)
        const result = spawnSync('bash', ['-e', join(dir, 'script.sh')], {
          encoding: 'utf8',
          env: {
            PATH: `${dir}:${process.env.PATH ?? ''}`,
            STUB_DIR: dir,
            GH_REPO: 'vouchington/vouchington',
            SIBLINGS: step?.env?.SIBLINGS ?? '',
            HEAD_SHA: headSha,
            HEAD_BRANCH: headRef,
            RUN_ID: String(ownId),
            CODE403: cancel.code403 === undefined ? '' : String(cancel.code403),
            ALL409: cancel.all409 ? '1' : '',
          },
        })
        let cancelled: number[] = []
        try {
          cancelled = readFileSync(join(dir, 'cancelled'), 'utf8')
            .split('\n')
            .filter(Boolean)
            .map(Number)
        } catch {
          // no cancel call was made
        }
        return { status: result.status, stdout: result.stdout, cancelled }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    it('cancels exactly the live sibling runs of this entry, and logs them', () => {
      const result = execute({})
      expect(result.cancelled).toEqual(expectedIds)
      expect(result.status).toBe(0)
      expect(result.stdout).toContain('Sibling runs to cancel: 101\n102\n109')
    })

    it('ignores HTTP 409 on every cancel', () => {
      const result = execute({ all409: true })
      expect(result.cancelled).toEqual(expectedIds)
      expect(result.status).toBe(0)
    })

    it('fails on a real cancel error after trying the remaining runs', () => {
      const result = execute({ code403: 101 })
      expect(result.cancelled).toEqual(expectedIds)
      expect(result.status).not.toBe(0)
    })
  })
})
