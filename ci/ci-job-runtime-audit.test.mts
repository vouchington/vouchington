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
    const options = {
      allow: [
        { job: '.github/workflows/tests-tooling.yml#tooling', maxMinutes: 26 },
        { job: '.github/workflows/prepare-postgres.yml#prepare-postgres', maxMinutes: 15 },
      ],
    }
    expect(applyRuntimeCaps(jobs, options)).toEqual({
      jobs,
      violations: [jobs[1], jobs[2], jobs[0]],
    })
  })

  it('keeps the standard budget for image builds with a missing or empty allow list', () => {
    const jobs = [result('validate-web-images / build', 600)]
    for (const options of [{}, { allow: [] }]) {
      expect(applyRuntimeCaps(jobs, options)).toEqual({ jobs, violations: jobs })
    }
  })

  it('applies a measured cap only to the reusable image build', () => {
    const options = {
      allow: [{ job: '.github/workflows/publish-web-images.yml#build', maxMinutes: 15 }],
    }
    const build = 'validate-web-images / build'
    const allowed = result(build, 700)
    const publish = result('validate-web-images / publish', 600)
    expect(applyRuntimeCaps([allowed, publish], options)).toEqual({
      jobs: [{ ...allowed, hardCeilingSeconds: 900, reasons: [] }, publish],
      violations: [publish],
    })
    for (const duration of [900, 901]) {
      const over = result(`${build} (amd64)`, duration)
      expect(applyRuntimeCaps([over], options).violations).toEqual([
        { ...over, hardCeilingSeconds: 900, reasons: ['sample-at-or-above-hard-ceiling'] },
      ])
    }
  })
})
