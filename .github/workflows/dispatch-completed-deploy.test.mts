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
    ['gh: Server Error (HTTP 502)', '', 2, true],
    ['gh: HTTP 502', '', 2, true],
    ['gh: HTTP 403', '', 1, false],
    ['malformed', '', 1, false],
    ['gh: HTTP 500', 'gh: HTTP 503', 2, false],
    ['gh: Forbidden (HTTP 403)', '', 1, false],
    ['connection refused', '', 1, false],
  ] as const)('reads route intent with errors "%s", "%s"', (first, second, count, ok) => {
    const dir = mkdtempSync(join(tmpdir(), 'dispatch-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env bash
if [[ " $* " == *" --jq "* ]]; then echo "Expected a raw GET" >&2; exit 1; fi
error=$FIRST
if [ -f calls ]; then error=$SECOND; fi
echo "$*" >> calls
if [ -n "$error" ]; then
  echo '<html>Bad Gateway</html>'
  if [ "$error" = malformed ]; then exit 0; fi
  echo "$error" >&2
  exit 1
fi
echo '{"jobs":[]}'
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
        SOURCE_RUN_ATTEMPT: '1',
        SOURCE_RUN_ID: '7',
        SOURCE_WORKFLOW_PATH: '.github/workflows/docs-publish.yml',
      },
    })
    const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n')
    expect(calls).toHaveLength(count)
    for (const call of calls)
      expect(call).toContain(
        'api --method GET repos/o/r/actions/runs/7/attempts/1/jobs?per_page=100',
      )
    expect(result.status === 0).toBe(ok)
    expect(result.stderr).toContain(first === 'malformed' ? 'parse error' : first)
    expect(result.stderr).toContain(second)
    expect(readFileSync(join(dir, 'output'), 'utf8').includes('should_dispatch=false')).toBe(ok)
  })

  it.each([
    ['1', ['success'], true],
    ['1', ['skipped'], false],
    ['2', ['success', 'none'], true],
    ['2', ['none', 'success'], true],
    ['2', ['skipped', 'skipped'], false],
  ] as const)(
    'with %s attempts and intents %j, dispatches: %s',
    (attempts, intents, dispatched) => {
      const dir = mkdtempSync(join(tmpdir(), 'dispatch-'))
      onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
      for (const [index, conclusion] of intents.entries()) {
        const jobs = conclusion === 'none' ? [] : [{ name: 'docs-deploy-intent', conclusion }]
        writeFileSync(join(dir, `attempt-${index + 1}.json`), JSON.stringify({ jobs }))
      }
      writeFileSync(
        join(dir, 'gh'),
        `#!/usr/bin/env bash
attempt=\${4##*/attempts/}
cat "attempt-\${attempt%%/*}.json"
`,
        { mode: 0o755 },
      )
      const result = spawnSync('bash', ['-c', step.run], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          PATH: `${dir}:${process.env['PATH']}`,
          GITHUB_OUTPUT: 'output',
          GITHUB_REPOSITORY: 'o/r',
          SOURCE_RUN_ATTEMPT: attempts,
          SOURCE_RUN_ID: '7',
          SOURCE_WORKFLOW_PATH: '.github/workflows/docs-publish.yml',
        },
      })
      expect(result.stderr).toBe('')
      expect(readFileSync(join(dir, 'output'), 'utf8')).toContain(`should_dispatch=${dispatched}\n`)
    },
  )
})
