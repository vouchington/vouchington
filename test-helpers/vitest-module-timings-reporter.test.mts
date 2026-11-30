import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  VitestModuleTimingsReporter,
  type ModuleTimingsReport,
  moduleMilliseconds,
} from './vitest-module-timings-reporter.mts'

const diagnostic = {
  environmentSetupDuration: 10,
  prepareDuration: 20,
  collectDuration: 400,
  setupDuration: 150,
  duration: 300,
}

describe('moduleMilliseconds', () => {
  it('adds every stage a worker spends on the file, not only its tests and hooks', () => {
    expect(moduleMilliseconds({ moduleId: '/a.test.mts', diagnostic: () => diagnostic })).toBe(880)
  })
})

describe('VitestModuleTimingsReporter', () => {
  const directories: string[] = []
  afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true })
  })

  it('writes one entry per test file, creating the output directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'module-timings-'))
    directories.push(directory)
    const outputFile = join(directory, 'nested', 'report.json')
    new VitestModuleTimingsReporter(outputFile).onTestRunEnd([
      { moduleId: '/a.test.mts', diagnostic: () => diagnostic },
      { moduleId: '/b.test.mts', diagnostic: () => ({ ...diagnostic, duration: 0 }) },
    ])
    expect(JSON.parse(readFileSync(outputFile, 'utf8')) as ModuleTimingsReport).toEqual({
      modules: [
        { moduleId: '/a.test.mts', milliseconds: 880 },
        { moduleId: '/b.test.mts', milliseconds: 580 },
      ],
    })
  })
})
