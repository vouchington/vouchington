import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { parse as parseYaml } from 'yaml'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

type Group = {
  patterns?: string[]
}

type Update = {
  cooldown?: { exclude?: string[] }
  directory?: string
  groups?: Record<string, Group>
  'open-pull-requests-limit'?: number
  'package-ecosystem'?: string
}

type NoMistakesRule = {
  rule: string
  options?: ReleaseAgeOptions
}

type ReleaseAgeOptions = {
  permanentPackages?: { name?: string }[]
  temporaryGroups?: { selectors?: string[] }[]
  temporarySelectors?: string[]
}

function readYamlFile(path: string): unknown {
  return parseYaml(readFileSync(`${repoRoot}/${path}`, 'utf8')) as unknown
}

function readDependabotUpdates(): Update[] {
  return (readYamlFile('.github/dependabot.yml') as { updates?: Update[] }).updates ?? []
}

function readReleaseAgePolicy(): ReleaseAgeOptions {
  const rules = readYamlFile('.no-mistakes/rules/policies/dependencies.yml') as NoMistakesRule[]
  const policy = rules.find(entry => entry.rule === 'pnpm-release-age-policy')
  if (!policy?.options) throw new Error('pnpm-release-age-policy options not found')
  return policy.options
}

function readPermanentPackages(policy: ReleaseAgeOptions): string[] {
  return (policy.permanentPackages ?? [])
    .map(entry => entry.name)
    .filter((name): name is string => typeof name === 'string')
}

function firstPartyDependabotPatterns(permanentPackages: string[]): string[] {
  return [
    ...new Set(
      permanentPackages.map(packageName => {
        if (packageName.startsWith('@jongleberry/')) return '@jongleberry/*'
        if (packageName.startsWith('@vouchington/')) return '@vouchington/*'
        return packageName
      }),
    ),
  ]
}

function readTemporarySelectors(policy: ReleaseAgeOptions): string[] {
  return [
    ...(policy.temporarySelectors ?? []),
    ...(policy.temporaryGroups ?? []).flatMap(group => group.selectors ?? []),
  ]
}

function readWorkspaceReleaseAgeExclusions(): string[] {
  return (
    (readYamlFile('pnpm-workspace.yaml') as { minimumReleaseAgeExclude?: string[] })
      .minimumReleaseAgeExclude ?? []
  )
}

describe('Dependabot policy', () => {
  it('keeps approved first-party cooldown and grouping patterns synchronized', () => {
    const rootNpmUpdate = readDependabotUpdates().find(
      update => update['package-ecosystem'] === 'npm' && update.directory === '/',
    )
    const exclusions = rootNpmUpdate?.cooldown?.exclude ?? []
    const firstParty = rootNpmUpdate?.groups?.['first-party']?.patterns ?? []
    const policy = readReleaseAgePolicy()
    const permanentPackages = readPermanentPackages(policy)
    const temporarySelectors = readTemporarySelectors(policy)
    const workspaceExclusions = readWorkspaceReleaseAgeExclusions()
    const expectedPatterns = firstPartyDependabotPatterns(permanentPackages)

    expect(exclusions.toSorted()).toEqual(expectedPatterns.toSorted())
    expect(firstParty.toSorted()).toEqual(expectedPatterns.toSorted())
    expect(workspaceExclusions.toSorted()).toEqual(
      [...permanentPackages, ...temporarySelectors].toSorted(),
    )
    expect(exclusions).toEqual(expect.arrayContaining(['@jongleberry/*', '@vouchington/*']))
    expect(exclusions.filter(pattern => !pattern.startsWith('@')).toSorted()).toEqual(
      permanentPackages.filter(packageName => !packageName.startsWith('@')).toSorted(),
    )
  })
})
