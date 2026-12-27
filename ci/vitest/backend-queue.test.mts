import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { queueShardFiles } from './backend-queue.mts'

const worker = 'backend/workers/import.real-glide.test.mts'
const mock = 'backend/queues/import.real-glide.mock.test.mts'

describe('backend queue shard files', () => {
  it('keeps only selected real queue files, including mocks', () => {
    expect(queueShardFiles([worker, 'backend/import.mock.test.mts', mock])).toEqual([worker, mock])
  })

  it('partitions the untimed inventory once across the non-budget shards, including empty shards', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'queue-files-'))
    for (const dir of ['workers', 'queues', 'node_modules'])
      mkdirSync(join(root.path, 'backend', dir), { recursive: true })
    for (const file of [worker, mock, 'backend/node_modules/extra.real-glide.test.mts'])
      writeFileSync(join(root.path, file), '')
    const shards = [1, 2, 3].map(index => queueShardFiles(['--shard', `${index}/3`], root.path))
    expect(shards).toEqual([[mock], [worker], []])
  })
})
