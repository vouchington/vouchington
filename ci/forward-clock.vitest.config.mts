import { configDefaults, defineConfig } from 'vitest/config'

import baseConfig from '../vitest.config.mts'
import { CLOCK_INCOMPATIBLE_TEST_GLOBS } from './forward-clock.mts'

// The regular config with the clock-incompatible test files excluded from every project. The
// `--exclude` flag only reaches the root config, and each project declares its own `exclude`, so
// the globs are added to each project here. The run uses this file through `--config`. `bail: 0`
// lists every failing test, where the base config stops after ten failures.
const projects = (baseConfig.test?.projects ?? []).map(project => {
  if (typeof project !== 'object' || project === null || !('test' in project)) return project
  return {
    ...project,
    test: {
      ...project.test,
      exclude: [
        ...(project.test?.exclude ?? configDefaults.exclude),
        ...CLOCK_INCOMPATIBLE_TEST_GLOBS,
      ],
    },
  }
})

// oxlint-disable-next-line no-mistakes/vitest-timeout-cap -- every timeout comes from the base config, which the cap rule already checks
export default defineConfig({ ...baseConfig, test: { ...baseConfig.test, bail: 0, projects } })
