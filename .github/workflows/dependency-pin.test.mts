import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { assertWorkflowInvariant } from '../test-helpers/workflow-fixtures.mts'

describe('reviewed dependency image pins', () => {
  it('has a Renovate manager that updates the shared pin', () => {
    const renovate = JSON.parse(readFileSync('renovate.json', 'utf8')) as {
      customManagers?: Array<{
        datasourceTemplate?: string
        description?: string
        managerFilePatterns?: string[]
        matchStrings?: string[]
      }>
    }
    const manager = renovate.customManagers?.find(
      candidate =>
        candidate.description === 'Reviewed GHCR dependency images used by CI and local tools',
    )
    assertWorkflowInvariant(manager, 'Expected the GHCR dependency Renovate manager')
    for (const filePattern of [
      '.github/workflows/*.yml',
      '.github/actions/*/action.yml',
      'dev/initialize',
      'dev/otel/compose.yaml',
    ]) {
      expect(manager.managerFilePatterns).toContain(filePattern)
    }

    const [matchString] = manager.matchStrings ?? []
    assertWorkflowInvariant(matchString, 'Expected the GHCR Renovate match expression')
    const inventory = JSON.parse(readFileSync('ci/dependency-mirror/images.json', 'utf8')) as {
      images: Array<{ package: string; tag: string; digest: string }>
    }
    for (const pkg of ['valkey', 'pgvector', 'buildkit', 'otel']) {
      const entry = inventory.images.find(candidate => candidate.package === `dependency-${pkg}`)
      assertWorkflowInvariant(entry, `Expected the ${pkg} inventory entry`)
      expect(
        new RegExp(matchString, 'u').exec(
          `ghcr.io/vouchington/${entry.package}:${entry.tag}@${entry.digest}`,
        )?.groups,
      ).toMatchObject({
        depName: `ghcr.io/vouchington/${entry.package}`,
        currentValue: entry.tag,
        currentDigest: entry.digest,
      })
    }
  })

  it('updates Dockerfile frontend digests from the verified GHCR tag', () => {
    const renovate = JSON.parse(readFileSync('renovate.json', 'utf8')) as {
      customManagers?: Array<{
        description?: string
        managerFilePatterns?: string[]
        matchStrings?: string[]
      }>
    }
    const manager = renovate.customManagers?.find(
      candidate =>
        candidate.description === 'Dockerfile frontend copied to reviewed GHCR dependency package',
    )
    assertWorkflowInvariant(manager, 'Expected the Dockerfile frontend Renovate manager')
    expect(manager.managerFilePatterns?.length).toBeGreaterThan(0)
    const pattern = manager.matchStrings?.[0]
    assertWorkflowInvariant(pattern, 'Expected the Dockerfile frontend matcher')
    // The inventory may already approve a newer digest while the consumer PR is still pending.
    for (const file of manager.managerFilePatterns ?? []) {
      const source = readFileSync(file, 'utf8')
      const groups = new RegExp(pattern, 'u').exec(source)?.groups
      expect(groups).toMatchObject({
        depName: 'ghcr.io/vouchington/dependency-dockerfile',
      })
      expect(groups?.currentValue).toMatch(/^[A-Za-z0-9_.-]+$/u)
      expect(groups?.currentDigest).toMatch(/^sha256:[0-9a-f]{64}$/u)
    }
  })

  it('updates only the secondary web Bun stage missed by the first-FROM updater', () => {
    const renovate = JSON.parse(readFileSync('renovate.json', 'utf8')) as {
      customManagers?: Array<{
        description?: string
        managerFilePatterns?: string[]
        matchStrings?: string[]
      }>
    }
    const manager = renovate.customManagers?.find(
      candidate => candidate.description === 'Secondary Bun runtime stage in the web Dockerfile',
    )
    assertWorkflowInvariant(manager, 'Expected the secondary web Bun Renovate manager')
    const pattern = manager.matchStrings?.[0]
    assertWorkflowInvariant(pattern, 'Expected the secondary web Bun matcher')
    const matches = [...readFileSync('web/Dockerfile', 'utf8').matchAll(new RegExp(pattern, 'gu'))]
    expect(matches).toHaveLength(1)
    expect(matches[0]?.groups).toMatchObject({
      depName: 'ghcr.io/vouchington/dependency-bun',
    })
    expect(matches[0]?.groups?.currentValue).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+-alpine$/u)
    expect(matches[0]?.groups?.currentDigest).toMatch(/^sha256:[0-9a-f]{64}$/u)
  })

  it('tracks every reviewed upstream image index', () => {
    const renovate = JSON.parse(readFileSync('renovate.json', 'utf8')) as {
      customManagers: Array<{ description: string; matchStrings: string[] }>
    }
    const manager = renovate.customManagers.find(
      candidate => candidate.description === 'Reviewed upstream image indexes copied to GHCR',
    )
    assertWorkflowInvariant(manager, 'Expected the upstream image manager')
    const pattern = manager.matchStrings[0]
    assertWorkflowInvariant(pattern, 'Expected the upstream image matcher')
    const inventory = JSON.parse(readFileSync('ci/dependency-mirror/images.json', 'utf8')) as {
      images: Array<{ source: string; tag: string; digest: string }>
    }
    for (const { source, tag, digest } of inventory.images) {
      const entry = JSON.stringify({ source, tag, digest }, null, 2)
      expect(new RegExp(pattern, 'u').exec(entry)?.groups).toMatchObject({
        depName: source,
        currentValue: tag,
        currentDigest: digest,
      })
    }
  })

  it.each(['backend/Dockerfile', 'backend/test-helpers/aws-emulator.mts', 'web/Dockerfile'])(
    'tracks the mirrored Node tag and digest in %s',
    file => {
      const renovate = JSON.parse(readFileSync('renovate.json', 'utf8')) as {
        customManagers: Array<{
          datasourceTemplate?: string
          managerFilePatterns: string[]
          matchStrings: string[]
        }>
      }
      const source = readFileSync(file, 'utf8')
      const matches = renovate.customManagers
        .filter(
          manager =>
            manager.datasourceTemplate === 'docker' && manager.managerFilePatterns.includes(file),
        )
        .flatMap(manager => manager.matchStrings)
        .flatMap(pattern => [...source.matchAll(new RegExp(pattern, 'gu'))])
        .filter(match => match.groups?.depName === 'ghcr.io/vouchington/dependency-node')
      expect(matches).toHaveLength(1)
      const groups = matches[0]?.groups
      expect(groups?.currentDigest).toMatch(/^sha256:[0-9a-f]{64}$/u)
      expect(source).toContain(
        `ghcr.io/vouchington/dependency-node:${groups?.currentValue}@${groups?.currentDigest}`,
      )
    },
  )

  it('updates only the backend Distroless runtime stage', () => {
    const renovate = JSON.parse(readFileSync('renovate.json', 'utf8')) as {
      customManagers?: Array<{
        datasourceTemplate?: string
        description?: string
        managerFilePatterns?: string[]
        matchStrings?: string[]
      }>
    }
    const manager = renovate.customManagers?.find(
      candidate =>
        candidate.description === 'Secondary Distroless runtime stage in the backend Dockerfile',
    )
    assertWorkflowInvariant(manager, 'Expected the backend Distroless Renovate manager')
    const pattern = manager.matchStrings?.[0]
    assertWorkflowInvariant(pattern, 'Expected the backend Distroless matcher')
    const matcher = new RegExp(pattern, 'gu')
    const matches = [...readFileSync('backend/Dockerfile', 'utf8').matchAll(matcher)]
    expect(matches).toHaveLength(1)
    expect(matches[0]?.groups).toMatchObject({
      depName: 'ghcr.io/vouchington/dependency-distroless-cc',
      currentValue: 'nonroot',
    })
    expect(matches[0]?.groups?.currentDigest).toMatch(/^sha256:[0-9a-f]{64}$/u)
    expect('FROM base-node AS builder').not.toMatch(new RegExp(pattern, 'u'))
  })
})
