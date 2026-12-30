import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { backendBunAssignments, backendBunFiles } from './backend-bun.mts'

const worker = 'backend/workers/import.real-glide.test.mts'
const mock = 'backend/queues/import.real-glide.mock.test.mts'
const initializer = 'backend/data-stores/psql/migrate.mock.test.mts'
const guarded = 'backend/queues/import.mock.test.mts'
const sentry = 'backend/services/post-content-limits/config.test.mts'
const analytics = 'backend/services/jwt-session/flows.test.mts'
const selection = [
  worker,
  mock,
  initializer,
  guarded,
  sentry,
  analytics,
  'backend/queues/import.no-data.mock.test.mts',
  'backend/queues/import.test.mts',
  'backend/api/v1/images/__tests__/index.real-presigner.s3.mock.test.mts',
]

describe('backend Bun shard files', () => {
  it('includes only assigned stores for trials with explicit or fallback sharding', () => {
    const store = 'backend/queues/import.test.mts'
    const other = 'backend/queues/other.test.mts'
    expect(backendBunAssignments([worker, store], process.cwd(), true).at(-1)).toBe(
      `backend-data-stores ${store}`,
    )
    using root = mkdtempDisposableSync(join(tmpdir(), 'stores-plan-'))
    mkdirSync(join(root.path, 'backend/queues'), { recursive: true })
    for (const file of [store, other, guarded]) writeFileSync(join(root.path, file), '')
    expect(backendBunAssignments(['--shard', '2/2'], root.path, true).at(-1)).toBe(
      `backend-data-stores ${other}`,
    )
  })

  it('rejects duplicate, unowned and reserved paths before launching either runner', () => {
    expect(() => backendBunAssignments([worker, worker])).toThrow('Duplicate backend shard path')
    expect(() => backendBunAssignments([worker, 'unowned.test.mts'])).toThrow('unowned.test.mts')
    const reserved = 'backend/api/v1/platform-stats/platform-stats.test.mts'
    expect(() => backendBunAssignments([reserved])).toThrow(reserved)
  })

  it('keeps empty projects between populated ones without assigning store files', () => {
    expect(
      backendBunAssignments([mock, 'backend/queues/import.test.mts', worker, guarded]),
    ).toEqual([
      `backend-real-glide-mq ${mock} ${worker}`,
      'backend/analytics-integration',
      `backend-mocks ${guarded}`,
      'backend-migration-initializers',
    ])
  })

  it.each([
    ['backend-real-glide-mq', [worker, mock]],
    ['backend-mocks', [guarded, sentry]],
    ['backend-migration-initializers', [initializer]],
    ['backend/analytics-integration', [analytics]],
  ] as const)(
    'keeps the selected files owned by %s and splits an untimed run exactly once',
    (project, expected) => {
      expect(backendBunFiles(project, selection)).toEqual(expected)
      using root = mkdtempDisposableSync(join(tmpdir(), 'backend-native-files-'))
      for (const file of [...selection, 'backend/node_modules/extra.real-glide.test.mts']) {
        mkdirSync(join(root.path, file, '..'), { recursive: true })
        writeFileSync(join(root.path, file), '')
      }
      const shards = [1, 2, 3].map(index =>
        backendBunFiles(project, ['--shard', `${index}/3`], root.path),
      )
      expect(shards.flat().toSorted()).toEqual(expected.toSorted())
      expect(shards[2]).toEqual([])
    },
  )
})
