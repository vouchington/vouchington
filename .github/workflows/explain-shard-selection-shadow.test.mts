import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  EXPLAIN_SHARDS,
  ORDINARY_SHARD_DOMAINS,
} from '../../backend/scripts/explain-analyze/explain-shards.mts'
import { findMisses, listShardEntryFiles, selectShards } from './explain-shard-selection-shadow.mts'

const DIR = 'backend/scripts/explain-analyze/'
const entries = listShardEntryFiles()
const moderationRunner = `${DIR}run-ordered-scenarios-moderation.mts`

function select(changedFiles: string[], reached: string[] = [], seedInputs: string[] = []) {
  return selectShards({
    changedFiles,
    seedInputs: new Set(seedInputs),
    entries,
    findReachedEntries: () => reached,
    exists: () => true,
  })
}

describe('shard entry files', () => {
  it('exist for every domain and fixed shard, so a renamed runner cannot silently select nothing', () => {
    const shards = new Set([...entries.values()])
    expect([...shards].toSorted()).toEqual([...EXPLAIN_SHARDS].toSorted())
    expect(entries.size).toBeGreaterThanOrEqual(
      Object.values(ORDINARY_SHARD_DOMAINS).flat().length + 2,
    )
    for (const file of entries.keys()) expect(existsSync(file), file).toBe(true)
  })
})

describe('selectShards', () => {
  it('selects the shard whose entry file a changed file reaches', () => {
    const selection = select(['backend/services/a.mts'], [moderationRunner])
    expect(selection.selected).toEqual(['posts-moderation'])
    expect(selection.wouldSkip).toHaveLength(EXPLAIN_SHARDS.length - 1)
  })

  it('skips every shard when nothing reaches an entry file', () => {
    expect(select(['backend/services/a.mts'])).toMatchObject({ mode: 'selected', selected: [] })
  })

  it('selects the shard of a changed entry file even when nothing imports it', () => {
    expect(select([moderationRunner]).selected).toEqual(['posts-moderation'])
    expect(select([`${DIR}pruning/migrate.mts`]).selected).toEqual(['partition'])
  })

  it.each([
    ['a seed input', 'backend/services/seeded.mts', ['backend/services/seeded.mts']],
    ['a migration', 'backend/data-stores/psql/migrations/001.sql', []],
    ['the harness', `${DIR}plan-expectations.mts`, []],
    ['a workflow', '.github/workflows/explain-analyze.yml', []],
    ['a composite action', '.github/actions/setup-backend/action.yml', []],
    ['a lockfile', 'pnpm-lock.yaml', []],
  ])('selects every shard when %s changes', (_name, file, seedInputs) => {
    const selection = select([file], [moderationRunner], seedInputs)
    expect(selection).toMatchObject({ mode: 'all', wouldSkip: [] })
    expect(selection.reason).toContain(file)
  })

  it('ignores tests and Markdown', () => {
    expect(select(['backend/services/a.test.mts', 'docs/x.md']).selected).toEqual([])
  })

  it('selects every shard for a deleted file', () => {
    const selection = selectShards({
      changedFiles: ['backend/services/gone.mts'],
      seedInputs: new Set(),
      entries,
      findReachedEntries: () => [],
      exists: () => false,
    })
    expect(selection.mode).toBe('all')
  })

  it('selects every shard when impact analysis fails', () => {
    const selection = selectShards({
      changedFiles: ['backend/services/a.mts'],
      seedInputs: new Set(),
      entries,
      findReachedEntries: () => {
        throw new Error('timed out')
      },
      exists: () => true,
    })
    expect(selection).toMatchObject({ mode: 'all', wouldSkip: [] })
    expect(selection.reason).toContain('timed out')
  })
})

describe('findMisses', () => {
  const jobs = [
    { name: 'test-explain-analyze / explain-analyze (partition)', conclusion: 'failure' },
    { name: 'test-explain-analyze / explain-analyze (hn-scale)', conclusion: 'success' },
    { name: 'test-explain-analyze / explain-analyze (copyright-recovery)', conclusion: 'failure' },
  ]

  it('reports would-skip shards that failed and ignores selected ones', () => {
    expect(findMisses(['partition', 'hn-scale'], jobs)).toEqual(['partition'])
  })
})
