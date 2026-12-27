import { describe, expect, it } from 'vitest'
import { assertBundleInputs, CPU_ONLY_MODULES } from './compile-backend-binaries.mts'

// Bun.build metafile input keys are paths relative to the repository root.
function metafile(...inputs: string[]) {
  return { metafile: { inputs: Object.fromEntries(inputs.map(input => [input, { imports: [] }])) } }
}

const EXPRESS = 'node_modules/.pnpm/express@fixture/node_modules/express/index.js'
const SHARP = 'node_modules/.pnpm/sharp@fixture/node_modules/sharp/lib/index.js'
const VURST_AI =
  'node_modules/.pnpm/@jongleberry+vurst-ai-linux-arm64-gnu@fixture/node_modules/@jongleberry/vurst-ai-linux-arm64-gnu/index.js'

describe('assertBundleInputs', () => {
  it('accepts a bundle without CPU-only modules', () => {
    expect(() =>
      assertBundleInputs('api', metafile(EXPRESS, 'backend/api/app.mts'), CPU_ONLY_MODULES),
    ).not.toThrow()
  })

  it('names the CPU-only modules a bundle includes', () => {
    expect(() =>
      assertBundleInputs('/out/api', metafile(EXPRESS, SHARP, VURST_AI), CPU_ONLY_MODULES),
    ).toThrow(`api bundles CPU-only modules: ${SHARP}, ${VURST_AI}`)
  })

  it('fails when the build wrote no metafile', () => {
    expect(() => assertBundleInputs('/out/api', {}, CPU_ONLY_MODULES)).toThrow(
      'bun build wrote no metafile for api',
    )
  })

  it('skips the exclusions for an executable without exclusions', () => {
    expect(() => assertBundleInputs('worker-cpu', metafile(SHARP), null)).not.toThrow()
  })
})
