import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'
import { parse } from 'yaml'

const workflow = parse(readFileSync('.github/workflows/dispatch-completed-deploy.yml', 'utf8')) as {
  jobs: { dispatch: { steps: { id: string; run: string }[] } }
}
const step = workflow.jobs.dispatch.steps.find(item => item.id === 'intent')
if (!step) throw new Error('Missing intent step')

describe('completed deploy dispatch', () => {
  it.each([
    ['', '', 1, true],
    ['502', '', 2, true],
    ['500', '503', 2, false],
    ['403', '', 1, false],
    ['connection refused', '', 1, false],
  ] as const)('reads route intent with errors "%s", "%s"', (first, second, count, ok) => {
    const dir = mkdtempSync(join(tmpdir(), 'dispatch-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env bash
error=$FIRST
if [ -f calls ]; then error=$SECOND; fi
echo "$*" >> calls
if [ -n "$error" ]; then echo "gh: failure (HTTP $error)" >&2; exit 1; fi
echo 0
`,
      { mode: 0o755 },
    )
    const result = spawnSync('bash', ['-c', step.run], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: `${dir}:${process.env['PATH']}`,
        FIRST: first,
        SECOND: second,
        GITHUB_OUTPUT: 'output',
        GITHUB_REPOSITORY: 'o/r',
        SOURCE_RUN_ID: '7',
        SOURCE_WORKFLOW_PATH: '.github/workflows/docs-publish.yml',
      },
    })
    const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n')
    expect(calls).toHaveLength(count)
    for (const call of calls)
      expect(call).toContain(
        'api --method GET repos/o/r/actions/runs/7/jobs?filter=all&per_page=100',
      )
    expect(result.status === 0).toBe(ok)
    expect(result.stderr).toContain(first)
    expect(result.stderr).toContain(second)
    expect(readFileSync(join(dir, 'output'), 'utf8').includes('should_dispatch=false')).toBe(ok)
  })
})
