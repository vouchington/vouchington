import { resolve } from 'node:path'
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'
import react from '@vitejs/plugin-react'
import type { TestProjectConfiguration } from 'vitest/config'
import {
  isStorybookBrowserEnabled,
  parseStorybookBrowserApiPort,
  parseStorybookBrowserMaxWorkers,
  storybookBrowserCacheDir,
  storybookBrowserConnectionTimeoutMs,
  storybookPreviewApiPath,
} from './environment.mts'
import { storybookMockResolveAliases } from './storybook-browser-aliases.mts'
import { applyStorybookBrowserOptimizeDeps } from './storybook-browser-optimize-deps.mts'

export const webAlias = {
  '@': resolve(process.cwd(), 'web'),
  react: resolve(process.cwd(), 'web/node_modules/react'),
  'react-dom': resolve(process.cwd(), 'web/node_modules/react-dom'),
}
// '@vouchington/html-utils', '@vouchington/phone-validation', '@vouchington/utils', 'uuid', and
// '@vouchington/session-jwt' are not direct web dependencies — they're pulled in transitively via
// '@ts-shared/utils' and '@ts-shared/session-jwt'. Nested Vite specifiers tell optimizeDeps to resolve each bare import
// through that specific parent package instead of requiring a direct declaration in web/package.json.
// Published `@vouchington/*` and first-party-exemption dependencies of those nested-include
// parents must also appear here. Vite otherwise rediscovers them after the first optimize
// pass, reloads, and aborts the virtual project-annotations import (issue #10042).
const transformWorkspaceMts = {
  name: `transform-storybook-browser-workspace-mts`,
  enforce: 'pre',
  async transform(code: string, id: string) {
    if (!id.endsWith('.mts') || !code.includes('with { type:')) return null

    return code.replace(
      /(^|\n)(\s*import\s+(?:[^"'\n]*\s+from\s+)?['"][^'"\n]+['"])\s+with\s+\{\s*type:\s*['"]json['"]\s*\}/g,
      '$1$2',
    )
  },
} as const

export const stripJsonImportAttributes = (code: string): string =>
  code.replace(/\s+(?:assert|with)\s*\{\s*type\s*:\s*(['"])json\1\s*\}/g, '')

export const storybookBrowserProject: TestProjectConfiguration = {
  extends: true as const,
  root: 'web',
  plugins: isStorybookBrowserEnabled
    ? [
        {
          name: `suppress-storybook-include-warning`,
          enforce: 'pre' as const,
          config(c: { test?: { include?: unknown[] } }) {
            if (c.test) c.test.include = []
          },
        },
        {
          name: `strip-json-import-attributes`,
          enforce: 'pre' as const,
          transform(code, id) {
            if (!/\.[cm]?[jt]sx?(?:$|\?)/.test(id)) return null
            const stripped = stripJsonImportAttributes(code)
            return stripped === code ? null : { code: stripped, map: null }
          },
        },
        storybookTest({ configDir: resolve(process.cwd(), 'web/.storybook') }),
        react(),
        {
          name: `reset-base`,
          enforce: 'post' as const,
          config: () => ({ base: '/', cacheDir: storybookBrowserCacheDir }),
          configResolved: applyStorybookBrowserOptimizeDeps,
        },
        transformWorkspaceMts,
      ]
    : [
        {
          // When browser mode is off, clear the include list so story files are never
          // selected by the test-impact analyzer or run by the vitest runner.
          name: `clear-storybook-include`,
          enforce: 'pre' as const,
          config(c: { test?: { include?: unknown[] } }) {
            if (c.test) c.test.include = []
          },
        },
      ],
  resolve: {
    alias: [
      ...storybookMockResolveAliases,
      { find: 'storybook/internal/preview-api', replacement: storybookPreviewApiPath },
      ...Object.entries(webAlias).map(([find, replacement]) => ({ find, replacement })),
    ],
  },
  define: {
    'process.env.__NEXT_ROUTER_BASEPATH': JSON.stringify(''),
  },
  server: {
    warmup: {
      clientFiles: ['storybook/**/*.stories.{ts,tsx}', storybookPreviewApiPath],
    },
  },
  test: {
    name: 'web-storybook-browser',
    maxWorkers: parseStorybookBrowserMaxWorkers(),
    include: ['storybook/**/*.stories.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/.git/**', 'node_modules/**', '.next/**'],
    // No project-level setupFiles: @storybook/addon-vitest registers its own setup file, which
    // applies .storybook/preview and the registered addons' previews. Calling
    // setProjectAnnotations from a setup file here throws SB_ADDON_VITEST_0002 in Storybook 11.
    // The root config's setupFiles (fake-timer guard) still apply through `extends: true`.
    // Share one module context so the virtual annotations module is fetched once
    // per browser session; isolated story files restored the setup-file flake.
    isolate: false,
    testTimeout: 5_000,
    hookTimeout: 5_000,
    api: { port: parseStorybookBrowserApiPort() },
    browser: {
      enabled: isStorybookBrowserEnabled,
      headless: true,
      connectTimeout: storybookBrowserConnectionTimeoutMs,
      provider: playwright({
        launchOptions: {
          channel: process.env['STORYBOOK_BROWSER_CHANNEL'] === 'chrome' ? 'chrome' : 'chromium',
        },
      }),
      instances: [{ browser: 'chromium' as const }],
    },
  },
}
