import { describe, expect, it } from 'vitest'

import { newestMainTimingsRunId, type ArtifactListing } from './latest-timings-run.mts'

function artifact(
  id: number,
  branch: string | null,
  createdAt: string,
  expired = false,
): ArtifactListing['artifacts'][number] {
  return {
    expired,
    created_at: createdAt,
    workflow_run: { id, head_branch: branch },
  }
}

describe('newestMainTimingsRunId', () => {
  it('picks the newest unexpired artifact saved on main, whatever the listing order', () => {
    const listing = {
      artifacts: [
        artifact(1, 'main', '2026-11-29T18:00:00Z'),
        artifact(3, 'main', '2026-12-01T18:00:00Z'),
        artifact(2, 'main', '2026-11-30T18:00:00Z'),
      ],
    }
    expect(newestMainTimingsRunId(listing)).toBe(3)
  })

  it('skips expired artifacts and artifacts from other branches', () => {
    const listing = {
      artifacts: [
        artifact(4, 'main', '2026-12-02T18:00:00Z', true),
        artifact(3, 'feature', '2026-12-01T18:00:00Z'),
        artifact(2, 'main', '2026-11-30T18:00:00Z'),
      ],
    }
    expect(newestMainTimingsRunId(listing)).toBe(2)
  })

  it('returns undefined when no artifact qualifies', () => {
    expect(newestMainTimingsRunId({ artifacts: [] })).toBeUndefined()
    expect(
      newestMainTimingsRunId({ artifacts: [artifact(1, null, '2026-11-29T18:00:00Z')] }),
    ).toBeUndefined()
  })
})
