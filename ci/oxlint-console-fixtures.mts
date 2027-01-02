export const freeTextLog = 'no-restricted-globals'

const consoleSource = `console.log('probe')
`

// Deployed backend, Lambda and Worker code logs through @ts-shared/utils/logger, nested configs included.
export const consoleProbes: Array<[path: string, source: string, expected: string[]]> = [
  ['backend/services/probe/console.mts', consoleSource, [freeTextLog]],
  ['backend/services/crawler-rss/console.mts', consoleSource, [freeTextLog]],
  ['backend/agents/console.mts', consoleSource, [freeTextLog]],
  ['backend/services/probe/console.test.mts', consoleSource, []],
  ['backend/services/crawler-rss/console.test.mts', consoleSource, []],
  ['backend/agents/__tests__/console.mts', consoleSource, []],
  ['backend/scripts/console.mts', consoleSource, []],
  ['backend/services/totp/staging-code.mts', consoleSource, []],
  ['backend/worker-runtime/observability.mts', consoleSource, [freeTextLog]],
  ['lambdas/image-resize/console.mts', consoleSource, [freeTextLog]],
  ['lambdas/image-resize/console.test.mts', consoleSource, []],
  ['lambdas/dev-server.mts', consoleSource, []],
  ['cloudflare-worker/src/console.mts', consoleSource, [freeTextLog]],
  ['cloudflare-worker/src/__tests__/console.mts', consoleSource, []],
]
