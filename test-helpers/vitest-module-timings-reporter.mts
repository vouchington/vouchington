import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import type { Reporter, TestModule } from 'vitest/node'

export type ModuleTimingsReport = {
  modules: { moduleId: string; milliseconds: number }[]
}

type TimedModule = Pick<TestModule, 'moduleId'> & {
  diagnostic(): Pick<
    ReturnType<TestModule['diagnostic']>,
    | 'environmentSetupDuration'
    | 'prepareDuration'
    | 'collectDuration'
    | 'setupDuration'
    | 'duration'
  >
}

/**
 * Wall time one test file costs a worker: environment setup, harness preparation, importing the
 * module and its setup files, and every test and hook. The JSON reporter's start and end times
 * span only the first test to the last, so they leave all of that but the tests out, which is
 * exactly the cost that makes a file expensive to place on a shard.
 */
export function moduleMilliseconds(testModule: TimedModule): number {
  const { environmentSetupDuration, prepareDuration, collectDuration, setupDuration, duration } =
    testModule.diagnostic()
  return environmentSetupDuration + prepareDuration + collectDuration + setupDuration + duration
}

/** Writes one entry per test file to `outputFile` when the run ends, for ci/vitest/timings.mts. */
export class VitestModuleTimingsReporter implements Reporter {
  readonly #outputFile: string

  constructor(outputFile: string) {
    this.#outputFile = outputFile
  }

  onTestRunEnd(testModules: ReadonlyArray<TimedModule>): void {
    const report: ModuleTimingsReport = {
      modules: testModules.map(testModule => ({
        moduleId: testModule.moduleId,
        milliseconds: moduleMilliseconds(testModule),
      })),
    }
    mkdirSync(dirname(this.#outputFile), { recursive: true })
    writeFileSync(this.#outputFile, `${JSON.stringify(report)}\n`)
  }
}
