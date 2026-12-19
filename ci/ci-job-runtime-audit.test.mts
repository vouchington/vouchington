import type { RuntimeJobResult } from 'vouchington-tooling/gha-runtime-audit'
import { describe, expect, it } from 'vitest'

import { applyRuntimeCaps, vouchingtonRuntimeAuditOptions } from './ci-job-runtime-audit.mts'

describe('CI job runtime audit wrapper', () => {
  it('keeps only area pull_request filters', () => {
    expect(vouchingtonRuntimeAuditOptions).toEqual({
      branch: 'main',
      workflows: [
        { name: 'Backend and Web', event: 'pull_request' },
        { name: 'Cloudflare Worker', event: 'pull_request' },
        { name: 'Lambdas', event: 'pull_request' },
        { name: 'Tooling', event: 'pull_request' },
      ],
      medianThresholdSeconds: 480,
    })
  })

  it('applies reusable job caps without changing the caller workflow’s own job', () => {
    function result(job: string, seconds: number): RuntimeJobResult {
      return {
        key: `Tooling / ${job}`,
        workflow: 'Tooling',
        job,
        maximumSeconds: seconds,
        medianSeconds: seconds,
        sampleCount: 5,
        samples: [],
        reasons: ['sample-at-or-above-hard-ceiling', 'five-sample-median-above-threshold'],
      }
    }
    const ordinary = result('tooling', 600)
    const allowed = result('test-tooling / tooling', 700)
    const { jobs, violations } = applyRuntimeCaps([ordinary, allowed])
    expect(jobs).toEqual([ordinary, { ...allowed, hardCeilingSeconds: 1560, reasons: [] }])
    expect(violations).toEqual([ordinary])
    const boundary = result('test-tooling / tooling (1)', 1560)
    expect(applyRuntimeCaps([boundary]).violations).toEqual([
      { ...boundary, hardCeilingSeconds: 1560, reasons: ['sample-at-or-above-hard-ceiling'] },
    ])
    const over = result('test-tooling / tooling', 1561)
    expect(applyRuntimeCaps([over]).violations).toEqual([
      { ...over, hardCeilingSeconds: 1560, reasons: ['sample-at-or-above-hard-ceiling'] },
    ])
  })
})
