import { cruise } from 'dependency-cruiser'
import { describe, expect, it, vi } from 'vitest'
import { listExplainSeedInputs } from './explain-analyze-seed-inputs.mts'

vi.mock(import('dependency-cruiser'), { spy: true })

describe('EXPLAIN seed cache inputs', () => {
  it('includes the RSS feed helper reached through the crawl-tier contract', async () => {
    expect(await listExplainSeedInputs()).toContain('backend/test-helpers/rss-feed-create.mts')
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
