import { readFileSync } from 'node:fs'
import picomatch from 'picomatch'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { trackedFiles } from '../tracked-files.mts'

const configDirectory = 'test-helpers/vitest-config/'
const testPlanPath = '.no-mistakes/testPlan/default.yml'

describe('Vitest test-plan triggers', () => {
  it('matches every tracked Vitest config file with a trigger', () => {
    const files = trackedFiles(process.cwd(), [configDirectory])
    expect(files.length).toBeGreaterThan(0)

    const config = parse(readFileSync(testPlanPath, 'utf8')) as {
      vitest: { fullSuiteTriggers: { triggers: { paths: string[] }[] } }
    }
    const triggers = config.vitest.fullSuiteTriggers.triggers.map(({ paths }) =>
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
