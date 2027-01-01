import '../generate-error-page-messages.mts'
import '../generate-route-selectors.mts'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import type { StorybookConfig } from '@storybook/nextjs-vite'
import type { Alias, AliasOptions } from 'vite'
import {
  buildStorybookAliases,
  supplyStorybookParentRenderTree,
  transformWorkspaceMts,
} from './vite-config-helpers'
import { createStorybookUseDirectiveLogFilter } from './use-directive-log'

const config: StorybookConfig = {
  stories: ['../storybook/**/*.stories.{ts,tsx}'],
  addons: [getAbsolutePath('@storybook/addon-a11y'), getAbsolutePath('@storybook/addon-vitest')],
  framework: {
    name: getAbsolutePath('@storybook/nextjs-vite'),
    options: {},
  },
  async viteFinal(viteConfig) {
    const existingAlias: AliasOptions = viteConfig.resolve?.alias ?? []
    const aliasArray: Alias[] = isAliasArray(existingAlias)
      ? [...existingAlias]
      : Object.entries(existingAlias).map(([find, replacement]) => ({ find, replacement }))
    const installedOnLog = viteConfig.build?.rolldownOptions?.onLog
    const directiveLogs = createStorybookUseDirectiveLogFilter({
      // Rolldown's onLog level is info | debug | warn. An error is not part of
      // that callback, so keep it on the default handler instead of forwarding
      // a level the installed callback cannot accept.
      previousOnLog: installedOnLog
        ? (level, log, defaultHandler) => {
            if (level === 'error') {
              defaultHandler(level, log)
              return
            }
            installedOnLog(level, log, (forwardedLevel, forwardedLog) => {
              defaultHandler(
                forwardedLevel,
                typeof forwardedLog === 'string' ? { message: forwardedLog } : forwardedLog,
              )
            })
          }
        : undefined,
    })

    return {
      ...viteConfig,
      base: process.env.STORYBOOK_BASE_PATH ?? '/storybook/',
      plugins: [
        supplyStorybookParentRenderTree,
        transformWorkspaceMts,
        ...(viteConfig.plugins ?? []),
        directiveLogs.plugin,
      ],
      build: {
        ...viteConfig.build,
        rolldownOptions: {
          ...viteConfig.build?.rolldownOptions,
          onLog: directiveLogs.onLog,
        },
      },
      optimizeDeps: {
        ...viteConfig.optimizeDeps,
        include: [...(viteConfig.optimizeDeps?.include ?? []), '@radix-ui/react-collapsible'],
      },
      resolve: {
        ...viteConfig.resolve,
        alias: buildStorybookAliases(aliasArray),
      },
      server: {
        ...viteConfig.server,
        // Crawl every story at dev-server startup so Vite discovers all deps before the
        // first Playwright fetch. Without this, incremental dep discovery triggers
        // "Re-optimizing because vite config has changed" mid-run, which restarts the
        // dev server and drops in-flight requests — causing sb-show-errordisplay and
        // stale ?v=<hash> 404s in the Playwright a11y suite.
        warmup: {
          ...viteConfig.server?.warmup,
          clientFiles: [
            ...(viteConfig.server?.warmup?.clientFiles ?? []),
            'storybook/**/*.stories.{ts,tsx}',
          ],
        },
      },
    }
  },
}

export default config

function getAbsolutePath(value: string): string {
  return dirname(fileURLToPath(import.meta.resolve(`${value}/package.json`)))
}

function isAliasArray(aliases: AliasOptions): aliases is readonly Alias[] {
  return Array.isArray(aliases)
}
