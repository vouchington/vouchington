import { cruise } from 'dependency-cruiser'
import { describe, expect, it, vi } from 'vitest'
import { listExplainSeedInputs } from './explain-analyze-seed-inputs.mts'

vi.mock(import('dependency-cruiser'), { spy: true })

describe('EXPLAIN seed cache inputs', () => {
  it('includes the error handler reached through the fixture loader and the database setup', async () => {
    const inputs = await listExplainSeedInputs([
      'backend/scripts/explain-analyze/seed-data/parallel-fixture-load.mts',
    ])

    expect(inputs).toContain('backend/modules/on-error/index.mts')
  })

  it('includes article markdown the seed reads from disk', async () => {
    const inputs = await listExplainSeedInputs([
      'backend/scripts/explain-analyze/seed-data/parallel-fixture-load.mts',
    ])

    expect(inputs).toContain('articles/about.md')
  })

  it('includes the SQL the archive step runs on the seeded server', async () => {
    const inputs = await listExplainSeedInputs([
      'backend/scripts/explain-analyze/seed-data/parallel-fixture-load.mts',
    ])

    expect(inputs).toContain('.github/workflows/explain-analyze-deferred-indexes.sql')
  })

  it('rejects a graph with an unresolved import', async ({ onTestFinished }) => {
    const mockCruise = vi.mocked(cruise, { partial: true, deep: true })
    onTestFinished(() => {
      mockCruise.mockReset()
    })
    mockCruise.mockResolvedValueOnce({
      output: { modules: [{ source: 'missing.mts', couldNotResolve: true }] },
    })

    await expect(listExplainSeedInputs()).rejects.toMatchObject({ code: 'UNRESOLVED_SEED_IMPORT' })
  })
})
