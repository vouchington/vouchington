import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { planCaches, writePlan } from './cache-budget.mts'

const sixHoursLater = Date.parse('2026-12-17T06:00:00Z')
const gib = 1024 ** 3
const sha = 'a'.repeat(64)
function cache(id: number, key: string, bytes = 100, ref = 'refs/heads/main') {
  return {
    id,
    key,
    ref,
    created_at: '2026-12-17T00:00:00Z',
    last_accessed_at: '2026-12-17T00:00:00Z',
    size_in_bytes: bytes,
  }
}

describe('Actions cache budget', () => {
  it('keeps the newest main snapshot across pages without deleting another architecture or ref', () => {
    const key = `explain-pgdata-v2-Linux-X64-${sha}-2026-12-17-${sha}`
    const newest = cache(1, key)
    const old = { ...cache(2, key.replace('12-17', '12-16')), created_at: '2026-12-16T00:00:00Z' }
    const plan = planCaches(
      [
        {
          actions_caches: [
            old,
            cache(3, key, 100, 'refs/pull/3/merge'),
            cache(4, key.replace('X64', 'ARM64')),
          ],
        },
        {
          actions_caches: [
            old,
            newest,
            cache(5, key, 100, 'refs/heads/gh-readonly-queue/main/pr-5'),
          ],
        },
      ],
      sixHoursLater,
    )
    expect(plan.remove).toEqual([2])
    expect(plan.before).toEqual({ count: 5, bytes: 500 })
    expect(plan.after).toEqual({ count: 4, bytes: 400 })
  })

  it.each(['refs/pull/3/merge', 'refs/heads/gh-readonly-queue/main/pr-5', 'refs/heads/topic'])(
    'expires only %s after six hours even with a recent access',
    ref => {
      const other = { ...cache(2, 'tool', 100, ref), last_accessed_at: '2026-12-17T05:59:00Z' }
      const pages = [{ actions_caches: [cache(1, 'tool'), other] }]
      expect(planCaches(pages, sixHoursLater - 1).remove).toEqual([])
      expect(planCaches(pages, sixHoursLater).remove).toEqual([])
      expect(planCaches(pages, sixHoursLater + 1).remove).toEqual([2])
    },
  )

  it('expires even the only main snapshot after 48 hours since last access', () => {
    const entry = { ...cache(1, 'tool'), created_at: '2026-12-15T00:00:00Z' }
    const pages = [{ actions_caches: [entry] }]
    const limit = Date.parse('2026-12-19T00:00:00Z')
    expect(planCaches(pages, limit - 1).remove).toEqual([])
    expect(planCaches(pages, limit).remove).toEqual([])
    expect(planCaches(pages, limit + 1).remove).toEqual([1])
  })

  it('groups runtime attempts, dates and hashes and breaks timestamp ties by ID', () => {
    const web = `Linux-ARM64-web-build-targets-ci-production-worker-assets-v1-${sha.slice(0, 40)}`
    const entries = [
      `${web}-12345678901-1`,
      `${web}-12345678902-2`,
      'daily-2026-12-16',
      'daily-2026-12-17',
      'tool-abcdef12',
      'tool-abcdef13',
      'tool-2.0.1',
      'tool-2.0.2',
    ]
    expect(
      planCaches(
        [{ actions_caches: entries.map((key, i) => cache(i + 1, key)) }],
        sixHoursLater + 1,
      ).remove,
    ).toEqual([5, 3, 1])
  })

  it.each([
    `Linux-ARM64-web-build-targets-ci-production-worker-assets-v1-${sha.slice(0, 40)}-12345678901-1`,
    'build-12345678901-2',
    `build-${sha.slice(0, 40)}`,
    'worker-attempt-2-input-abcdef12',
    'worker-run_id-123-input-abcdef12',
  ])('gives active run keys six hours before pruning %s', key => {
    const pages = [{ actions_caches: [cache(1, key), cache(2, key)] }]
    expect(planCaches(pages, sixHoursLater - 1).remove).toEqual([])
    expect(planCaches(pages, sixHoursLater).remove).toEqual([])
    expect(planCaches(pages, sixHoursLater + 1).remove).toEqual([1])
  })

  it('prunes superseded inputs immediately while counting protected runtime bytes', () => {
    const pages = [
      {
        actions_caches: [
          cache(1, `input-${sha}`),
          cache(2, `input-${'b'.repeat(64)}`),
          cache(3, 'build-12345678901-1', gib + 1),
          cache(4, 'build-12345678902-1'),
        ],
      },
    ]
    expect(planCaches(pages, sixHoursLater - 1)).toMatchObject({
      remove: [1],
      overBudget: true,
      after: { count: 3 },
    })
  })

  it('counts every ref and accepts exactly five GiB at one GiB each', () => {
    const entries = Array.from({ length: 5 }, (_, i) => cache(i + 1, `tool-${i}`, gib))
    expect(planCaches([{ actions_caches: entries }], sixHoursLater).overBudget).toBe(false)
    expect(
      planCaches(
        [{ actions_caches: [...entries, cache(6, 'other', 1, 'refs/pull/6/merge')] }],
        sixHoursLater,
      ).overBudget,
    ).toBe(true)
  })

  it('publishes a numeric list and the oversized entry even when the budget fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cache-budget-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const large = cache(3, 'large', gib + 1)
    expect(
      writePlan(
        dir,
        [{ actions_caches: [cache(1, 'seed-abcdef12'), cache(2, 'seed-abcdef13'), large] }],
        sixHoursLater,
      ),
    ).toBe(true)
    expect(readFileSync(join(dir, 'delete.txt'), 'utf8')).toBe('1\n')
    expect(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))).toMatchObject({
      oversized: [large],
      overBudget: true,
    })
  })
})
