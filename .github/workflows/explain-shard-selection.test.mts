import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  EXPLAIN_SHARDS,
  ORDINARY_SHARD_DOMAINS,
} from '../../backend/scripts/explain-analyze/explain-shards.mts'
import { listShardEntryFiles, selectShards } from './explain-shard-selection.mts'

const DIR = 'backend/scripts/explain-analyze/'
const entries = listShardEntryFiles()
const moderationRunner = `${DIR}run-ordered-scenarios-moderation.mts`

function select(changedFiles: string[], reached: string[] = [], seedInputs: string[] = []) {
  return selectShards({
    changedFiles,
    seedInputs: new Set(seedInputs),
    entries,
    readDependencyReport: () => ({
      files: reached.map(path => ({ path, depth: 1 })),
      diagnostics: [],
    }),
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
    expect([...entries.keys()].filter(file => !existsSync(file))).toEqual([])
  })
})

describe('selectShards', () => {
  it('selects the shard whose entry file a changed file reaches', () => {
    const selection = select(['backend/services/a.mts'], [moderationRunner])
    expect(selection.selected).toEqual(['posts-moderation'])
    expect(selection.skipped).toHaveLength(EXPLAIN_SHARDS.length - 1)
  })

  it.each([
    ['publication-scope-pages', 'run-ordered-scenarios-publication-topics', 'copyright-recovery'],
    ['notification-visibility', 'run-ordered-scenarios-publication-topics', 'copyright-recovery'],
    ['ai-usage-retention-capacity', 'run-ordered-scenarios-after-retention', 'topics-retention'],
    ['crawler-refresh-tier-filtered', 'run-ordered-scenarios-search-entities', 'feeds-search'],
    ['removal-eligible-pages', 'run-ordered-scenarios-search-entities', 'feeds-search'],
    ['topic-merge-parent-capacity', 'run-capacity-audit-scenarios', 'embeddings-capacity'],
    ['topic-merge-alias-capacity', 'run-capacity-audit-scenarios', 'embeddings-capacity'],
  ])('selects the owning shard for the isolated %s fixture', (fixture, runner, shard) => {
    expect(
      select([`${DIR}run-scenarios/${fixture}.mts`], [`${DIR}${runner}.mts`]).selected,
    ).toEqual([shard])
  })

  it('skips every shard when nothing reaches an entry file', () => {
    expect(select(['backend/services/a.mts'])).toMatchObject({ mode: 'selected', selected: [] })
  })

  it('selects the shard of a changed entry file even when nothing imports it', () => {
    expect(select([moderationRunner]).selected).toEqual(['posts-moderation'])
    expect(select([`${DIR}pruning/migrate.mts`]).selected).toEqual(['partition'])
  })

  it.each([
    ['a local article', 'articles/example.md', []],
    ['a seed input', 'backend/services/seeded.mts', ['backend/services/seeded.mts']],
    ['a migration', 'backend/data-stores/psql/migrations/001.sql', []],
    ['the harness', `${DIR}plan-expectations.mts`, []],
    ['the native coverage converter', 'ci/native-coverage.mts', []],
    ['a workflow', '.github/workflows/explain-analyze.yml', []],
    ['a composite action', '.github/actions/setup-backend/action.yml', []],
    ['a lockfile', 'pnpm-lock.yaml', []],
  ])('selects every shard when %s changes', (_name, file, seedInputs) => {
    const selection = select([file], [moderationRunner], seedInputs)
    expect(selection).toMatchObject({ mode: 'all', skipped: [] })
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
      readDependencyReport: () => ({ files: [], diagnostics: [] }),
      exists: () => false,
    })
    expect(selection.mode).toBe('all')
  })

  it('selects every shard when impact analysis fails', () => {
    const selection = selectShards({
      changedFiles: ['backend/services/a.mts'],
      seedInputs: new Set(),
      entries,
      readDependencyReport: () => {
        throw new Error('timed out')
      },
      exists: () => true,
    })
    expect(selection).toMatchObject({ mode: 'all', skipped: [] })
    expect(selection.reason).toContain('timed out')
  })

  it('selects every shard when a report has an unresolved importer and reaches no shard entries', () => {
    const importer = 'backend/services/a.mts'
    const selection = selectShards({
      changedFiles: [importer],
      seedInputs: new Set(),
      entries,
      readDependencyReport: () => ({
        files: [],
        diagnostics: [
          {
            kind: 'invalid-extends',
            config: 'backend/tsconfig.json',
            file: importer,
            detail: 'Cannot resolve the base config',
            candidates: [],
          },
        ],
      }),
      exists: () => true,
    })
    expect(selection).toMatchObject({ mode: 'all', selected: EXPLAIN_SHARDS, skipped: [] })
    expect(selection.reason).toContain(`at ${importer}: Cannot resolve the base config`)
  })
})
