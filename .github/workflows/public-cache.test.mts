import { spawnSync } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import { measureCache } from '../../ci/public-cache.mts'
import { loadWorkflowInventory } from '../../ci/workflow-inventory.mts'

function sample(explore: string[], countries: string[] = [], mixed = false) {
  return vi.fn<typeof fetch>(async (_input, init) => {
    const html = new Headers(init?.headers).get('accept') === 'text/html'
    const results = html ? explore : countries
    const mixedRegion = mixed && results.length === 1
    const result = results.shift() ?? 'HIT'
    const body =
      result === 'DROP'
        ? new ReadableStream({
            pull(controller) {
              controller.error(new Error('private stream failure'))
            },
          })
        : 'private body'
    return new Response(body, {
      headers: {
        'content-type': html ? 'text/html' : 'application/json',
        'cf-ray': mixedRegion ? 'private-SEA' : 'private-LAX',
        'x-voucha-cache-result': result === 'DROP' ? 'HIT' : result,
      },
    })
  })
}

describe('public cache schedule', () => {
  it('requires independent opt-ins and excludes production from manual dispatch', () => {
    const path = '.github/workflows/public-cache.yml'
    const { documents } = loadWorkflowInventory(process.cwd(), [path])
    const jobs = documents[path]?.jobs
    expect(jobs?.production?.if).toBe(
      "github.event_name == 'schedule' && github.repository == 'vouchington/vouchington' && vars.PRODUCTION_CACHE_PROBE_ENABLED == '1'",
    )
    expect(jobs?.staging?.if).toBe(
      "github.ref == 'refs/heads/main' && github.repository == 'vouchington/vouchington' && vars.STAGING_CACHE_PROBE_ENABLED == '1'",
    )
  })

  it('keeps the other samples and recovers after one dropped body', async () => {
    const send = sample(['DROP'])
    const report = await measureCache('production', undefined, send)
    expect(send).toHaveBeenCalledTimes(12)
    expect(report).toEqual({
      result: 'healthy',
      samples:
        'production LAX explore ERROR/HIT, countries HIT/HIT, explore HIT/HIT, countries HIT/HIT, explore HIT/HIT, countries HIT/HIT',
    })
  })

  it('reports failure when the same route drops the second body in every pair', async () => {
    const send = sample([], ['HIT', 'DROP', 'HIT', 'DROP', 'HIT', 'DROP'])
    const report = await measureCache('production', undefined, send)
    expect(send).toHaveBeenCalledTimes(12)
    expect(report.result).toBe('failed')
    expect(report.samples).toBe(
      `production LAX ${Array(3).fill('explore HIT/HIT, countries HIT/ERROR').join(', ')}`,
    )
  })

  it('accepts cold fills and one eviction, with a fixed signed-out sample', async () => {
    const send = sample(['MISS', 'HIT', 'MISS', 'MISS', 'HIT', 'HIT'])
    const report = await measureCache('staging', 'fixture:gate', send)
    expect(report.result).toBe('healthy')
    expect(report.samples).toContain('staging LAX explore MISS/HIT')
    expect(report.samples).not.toMatch(/private|fixture|https|gate/u)
    expect(send).toHaveBeenCalledTimes(12)
    for (const [, init] of send.mock.calls) {
      const headers = new Headers(init?.headers)
      expect(headers.has('authorization')).toBe(true)
      expect(headers.has('cookie')).toBe(false)
      expect(init?.redirect).toBe('error')
    }
  })

  it('requires three failures on one route and never forwards the gate to production', async () => {
    const send = sample([], Array(6).fill('REJECTED'))
    expect((await measureCache('production', 'fixture:gate', send)).result).toBe('failed')
    for (const [, init] of send.mock.calls) {
      expect(new Headers(init?.headers).has('authorization')).toBe(false)
    }
    const alternating = sample(
      ['MISS', 'MISS', 'HIT', 'HIT', 'MISS', 'MISS'],
      ['HIT', 'HIT', 'MISS', 'MISS'],
    )
    expect((await measureCache('production', undefined, alternating)).result).toBe('inconclusive')
    const mixed = sample(Array(6).fill('MISS'), [], true)
    expect((await measureCache('production', undefined, mixed)).result).toBe('inconclusive')
  })

  it('fails closed without staging access and redacts transport failures', async () => {
    const send = vi.fn<typeof fetch>().mockRejectedValue(new Error('private'))
    await expect(measureCache('staging', '', send)).rejects.toThrow('Missing staging')
    expect(send).not.toHaveBeenCalled()
    const report = await measureCache('production', undefined, send)
    expect(report.result).toBe('failed')
    expect(report.samples).not.toContain('private')
  })

  it.each([
    ['healthy', '', 0, ''],
    ['inconclusive', '7', 0, ''],
    ['failed', '', 1, 'POST'],
    ['failed', '7', 1, 'PATCH repos/test/repo/issues/7 -f body='],
    ['healthy', '7', 0, 'state=closed'],
  ] as const)('reconciles %s with existing issue %s', (result, existing, status, mutation) => {
    const run = spawnSync(
      'bash',
      [
        '-c',
        `
      gh() {
        if [[ "$3" == GET ]]; then echo "$EXISTING"; else echo "$*"; fi
      }
      source .github/workflows/public-cache-report.sh
    `,
      ],
      {
        encoding: 'utf8',
        env: {
          RESULT: result,
          EXISTING: existing,
          GITHUB_JOB: 'staging',
          GITHUB_REPOSITORY: 'test/repo',
          SAMPLES: 'fixture',
        },
      },
    )
    expect(run.stderr).toBe('')
    expect(run.status).toBe(status)
    expect(run.stdout.includes('--method')).toBe(Boolean(mutation))
    expect(run.stdout).toContain(mutation)
  })
})
