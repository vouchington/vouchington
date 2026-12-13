import { describe, expect, it } from 'vitest'

import { vouchingtonRuntimeAuditOptions } from './ci-job-runtime-audit.mts'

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
})
