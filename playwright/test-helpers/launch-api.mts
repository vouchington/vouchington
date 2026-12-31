// oxlint-disable-next-line vitest/no-import-node-test -- The standalone Playwright API process runs outside Vitest.
import { mock } from 'node:test'
import { installStripeCheckout } from './stripe-checkout.mts'
import { apiEgressProxyTransport } from '../../backend/modules/api-egress-proxy/index.mts'
import { createOpenAIModerationResponse } from '../../backend/test-helpers/openai.mts'
import { installRssEmbedReadFault } from '../../backend/test-helpers/rss-embed-read-fault.mts'
import { installPersonalEvalProvider } from '../../backend/test-helpers/personal-eval-provider.mts'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCompileCli } from '../../backend/services/localization/compile-catalog.mts'
import { localizationSqlitePath } from '../../backend/services/localization/database.mts'
import { installFakeVertexIfUnconfigured } from '../../dev/fake-vertex.mts'

if (!existsSync(localizationSqlitePath())) {
  const directory = mkdtempSync(join(tmpdir(), 'voucha-playwright-localization-'))
  process.once('exit', () => rmSync(directory, { recursive: true, force: true }))
  const output = join(directory, 'catalog.sqlite')
  await runCompileCli(['--source', 'localization/catalog', '--output', output])
  process.env.LOCALIZATION_SQLITE_PATH = output
}

// No Playwright project has a Google Cloud project yet, so both answer Vertex in-process.
installFakeVertexIfUnconfigured()

// Keep the SDK and moderation policy real. Only the test API's provider transport is local.
process.env.OPENAI_API_KEY ||= 'playwright-moderation'
const routedFetch = apiEgressProxyTransport.getRoutedFetch
const testFetch: typeof routedFetch = (route, profile) => {
  if (route !== 'openai_moderation_enabled') return routedFetch(route, profile)
  return async () => Response.json(createOpenAIModerationResponse())
}
mock.method(apiEgressProxyTransport, 'getRoutedFetch', testFetch)

// The notice page shows a closed state while intake is off. Only the switch is set: the Playwright
// stack has no S3 or SES configuration, so the specs stub the submit itself.
process.env.COPYRIGHT_INTAKE_ENABLED = 'true'

await installPersonalEvalProvider()
await installStripeCheckout()
installRssEmbedReadFault()

await import('../../backend/entrypoints/api/serve.mts')
