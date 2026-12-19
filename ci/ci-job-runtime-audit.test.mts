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

  function result(job: string, seconds: number, workflow = 'Backend and Web'): RuntimeJobResult {
    return {
      key: `${workflow} / ${job}`,
      workflow,
      job,
      maximumSeconds: seconds,
      medianSeconds: seconds,
      sampleCount: 5,
      samples: [],
      reasons: ['sample-at-or-above-hard-ceiling', 'five-sample-median-above-threshold'],
    }
  }

  it('keeps the standard ceiling and median for tests and setup despite their timeouts', () => {
    const jobs = [
      result('tooling', 600, 'Tooling'),
      result('test-tooling / tooling', 700, 'Tooling'),
      result('prepare-postgres / prepare-postgres', 650),
    ]
    expect(applyRuntimeCaps(jobs)).toEqual({ jobs, violations: [jobs[1], jobs[2], jobs[0]] })
  })

  it('applies a measured cap only to the reusable image build', () => {
    const seconds = new Map([['.github/workflows/publish-web-images.yml#build', 900]])
    const build = 'validate-web-images / build'
    const allowed = result(build, 700)
    const publish = result('validate-web-images / publish', 600)
    expect(applyRuntimeCaps([allowed, publish], seconds)).toEqual({
      jobs: [{ ...allowed, hardCeilingSeconds: 900, reasons: [] }, publish],
      violations: [publish],
    })
    for (const duration of [900, 901]) {
      const over = result(`${build} (amd64)`, duration)
      expect(applyRuntimeCaps([over], seconds).violations).toEqual([
        { ...over, hardCeilingSeconds: 900, reasons: ['sample-at-or-above-hard-ceiling'] },
      ])
    }
  })
})
