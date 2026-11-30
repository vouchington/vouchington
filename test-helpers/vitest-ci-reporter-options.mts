import {
  VitestNoSkipsReporter,
  createVitestTeardownOverrunReporter,
} from 'vouchington-tooling/vitest-diagnostics'

import { VitestModuleTimingsReporter } from './vitest-module-timings-reporter.mts'

// Set by a CI shard that records per-file durations for ci/vitest/timings.mts.
const timingsReportFile = process.env['VITEST_TIMINGS_REPORT_FILE']

export const vitestCiReporterOptions = {
  fileProgressPrefix: '[backend-unit-file]',
  storybookProgressPrefix: '[storybook-browser-progress]',
  extraReporters: [
    new VitestNoSkipsReporter(),
    createVitestTeardownOverrunReporter(),
    ...(timingsReportFile ? [new VitestModuleTimingsReporter(timingsReportFile)] : []),
  ],
}
