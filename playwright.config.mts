import { defineConfig } from '@playwright/test'
import { CHROMIUM_USE, createVouchaPlaywrightConfig } from './playwright/config/shared-config.mts'
import { validatePlaywrightConfigTimeouts } from './playwright/config/test-timeout.mts'

// no-mistakes-disable-next-line test-no-retries: the rule cannot follow createVouchaPlaywrightConfig(); ci/playwright-config.test.mts checks the loaded config has no retries.
export default validatePlaywrightConfigTimeouts(
  defineConfig(
    createVouchaPlaywrightConfig({
      testDir: './playwright/tests',
      timeout: 30_000,
      junitOutputFile: 'test-report.junit.xml',
      backendCommand:
        'NODE_ENV=test PLAYWRIGHT_TEST=true SKIP_CAPTCHA_VERIFICATION=true node playwright/test-helpers/launch-api.mts',
      reuseExistingServer: false,
      projects: [
        {
          name: 'setup',
          testDir: './playwright/setup',
          testMatch: '**/*.setup.mts',
          use: CHROMIUM_USE,
        },
        {
          name: 'chromium',
          testIgnore: [
            '**/my/reauth-dialog.spec.mts',
            '**/routes/route-sweep-*.spec.mts',
            '**/seo/route-a11y-*.spec.mts',
          ],
          use: CHROMIUM_USE,
          dependencies: ['setup'],
        },
        {
          name: 'reauth-dialog',
          testMatch: '**/my/reauth-dialog.spec.mts',
          use: CHROMIUM_USE,
          dependencies: ['setup'],
        },
        {
          name: 'route-sweep',
          testMatch: '**/routes/route-sweep-*.spec.mts',
          use: CHROMIUM_USE,
          dependencies: ['setup'],
        },
        {
          name: 'route-a11y',
          testMatch: '**/seo/route-a11y-*.spec.mts',
          use: CHROMIUM_USE,
          dependencies: ['setup'],
        },
      ],
    }),
  ),
)
