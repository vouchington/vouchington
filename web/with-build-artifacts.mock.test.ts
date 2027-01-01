import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from 'next/constants'

const execFileSync = vi.hoisted(() => vi.fn<(file: string, args: string[]) => void>())
// The module only uses this export; the full type has many more.
vi.mock(
  import('node:child_process'),
  () => ({ execFileSync }) as unknown as typeof import('node:child_process'),
)

import { withBuildArtifacts } from './with-build-artifacts'

describe('withBuildArtifacts', () => {
  beforeEach(() => {
    execFileSync.mockReset()
  })

  it.each([PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD])(
    'runs every generator in %s',
    phase => {
      const config = { poweredByHeader: false }

      expect(withBuildArtifacts(config)(phase)).toBe(config)
      expect(execFileSync.mock.calls.map(([, args]) => args[0])).toEqual([
        expect.stringMatching(/web\/generate-membership-benefit-catalog\.ts$/),
        expect.stringMatching(/web\/generate-error-page-messages\.mts$/),
        expect.stringMatching(/web\/generate-route-selectors\.mts$/),
      ])
    },
  )

  it('runs nothing when the built server starts', () => {
    withBuildArtifacts({})(PHASE_PRODUCTION_SERVER)

    expect(execFileSync).not.toHaveBeenCalled()
  })
})
