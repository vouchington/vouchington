import {
  type VitestReporter,
  VitestNoSkipsReporter,
  createVitestTeardownOverrunReporter,
} from 'vouchington-tooling/vitest-diagnostics'

// Set by a CI shard that records per-file durations for ci/vitest/timings.mts.
const timingsReportFile = process.env['VITEST_TIMINGS_REPORT_FILE']

export const vitestCiReporterOptions = {
  fileProgressPrefix: '[backend-unit-file]',
  storybookProgressPrefix: '[storybook-browser-progress]',
  extraReporters: [
    new VitestNoSkipsReporter(),
    createVitestTeardownOverrunReporter(),
    ...(timingsReportFile
      ? [['json', { outputFile: timingsReportFile }] satisfies VitestReporter]
      : []),
  ],
}
