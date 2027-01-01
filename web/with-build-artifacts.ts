import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import type { NextConfig } from 'next'
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants'

const GENERATORS = [
  'generate-membership-benefit-catalog.ts',
  'generate-error-page-messages.mts',
  'generate-route-selectors.mts',
]

/** The standalone server uses the bundled artifacts without build-time dependencies. */
export function withBuildArtifacts(config: NextConfig) {
  return (phase: string): NextConfig => {
    if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_BUILD) {
      for (const generator of GENERATORS)
        execFileSync(process.execPath, [join(import.meta.dirname, generator)], { stdio: 'inherit' })
    }
    return config
  }
}
