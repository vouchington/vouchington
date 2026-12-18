import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { parse } from 'yaml'

const workflow = parse(readFileSync(new URL('./cleanup-artifacts.yml', import.meta.url), 'utf8'))
const steps = workflow.jobs['prune-caches'].steps
const deletion = steps.find(
  (step: { name: string }) => step.name === 'Delete superseded main caches',
)

describe('scheduled cache deletion', () => {
  it.each([
    ['404', 0],
    ['403', 1],
    ['500', 1],
    ['offline', 1],
  ] as const)('continues after %s and reports the overall result', (response, status) => {
    const cwd = mkdtempSync(join(tmpdir(), 'cache-delete-'))
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
    writeFileSync(join(cwd, 'pending.ids'), '1\n2\n3\n')
    const result = spawnSync(
      'bash',
      [
        '-ec',
        `
      curl() {
        if [[ "$*" == */1 ]]; then
          [[ "$RESPONSE" != offline ]] || return 7
          echo "$RESPONSE"
        else
          echo 204
        fi
      }
      ${deletion.run}
    `,
      ],
      {
        cwd,
        encoding: 'utf8',
        env: {
          RESPONSE: response,
          GITHUB_API_URL: 'https://example.invalid',
          GITHUB_REPOSITORY: 'owner/repo',
        },
      },
    )
    expect(result.status).toBe(status)
    expect(result.stdout).toContain(
      `DELETE cache 1 returned ${response === 'offline' ? '000' : response}`,
    )
    expect(result.stdout).toContain('DELETE cache 3 returned 204')
  })

  it('checks usage after deletion failures', () => {
    expect(steps[steps.indexOf(deletion) + 1]).toMatchObject({
      name: 'Check actual repository usage after pruning',
      if: '${{ !cancelled() }}',
    })
  })
})
