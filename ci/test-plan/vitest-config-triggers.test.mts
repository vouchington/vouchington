import { readFileSync } from 'node:fs'
import picomatch from 'picomatch'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { trackedFiles } from '../tracked-files.mts'

const configDirectory = 'test-helpers/vitest-config/'
const testPlanPath = '.no-mistakes/testPlan/default.yml'

function loadTriggers() {
  const config = parse(readFileSync(testPlanPath, 'utf8')) as {
    vitest: { fullSuiteTriggers: { triggers: { paths: string[]; targets?: string[] }[] } }
  }
  return config.vitest.fullSuiteTriggers.triggers
}

describe('Vitest test-plan triggers', () => {
  it('runs the web projects when only the route catalog changes', () => {
    const trigger = loadTriggers().find(({ paths }) =>
      paths.includes('localization/catalog/routes.json'),
    )

    expect(trigger?.targets).toEqual(
      expect.arrayContaining(['web', 'web-api', 'web-storybook', 'web-storybook-browser']),
    )
  })

  it('matches every tracked Vitest config file with a trigger', () => {
    const files = trackedFiles(process.cwd(), [configDirectory])
    expect(files.length).toBeGreaterThan(0)

    const triggers = loadTriggers().map(({ paths }) =>
      paths.map(path => {
        const trimmed = path.trim()
        const excluded = trimmed.startsWith('!')
        const glob = (excluded ? trimmed.slice(1) : trimmed).trim().replace(/^(?:\.\/)+/, '')
        // The planner lets a single star match separators, and includes dotfiles.
        const matches = picomatch(glob, { bash: true, dot: true, noext: true, nonegate: true })
        return { excluded, matches }
      }),
    )
    const unmatched = files.filter(
      file =>
        !triggers.some(
          patterns => patterns.findLast(({ matches }) => matches(file))?.excluded === false,
        ),
    )

    expect(unmatched).toEqual([])
  })
})
