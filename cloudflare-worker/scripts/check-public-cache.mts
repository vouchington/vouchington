import metadata from '../package.json' with { type: 'json' }
import { checkPublicCache } from './sample-public-cache.mts'

const args = process.argv.slice(2)
const [origin] = args
if (args.length > 1) {
  console.error('Expected at most one argument. See --help.')
  process.exitCode = 1
} else if (origin === '--help' || origin === '-h') {
  console.log(`Usage: bun cloudflare-worker/scripts/check-public-cache.mts [HTTPS_ORIGIN]
Check visitor and bot cache reuse for home, Explore and the countries API,
/unknown/missing-page (404) and /data-points (308 to /experiences, never followed). Defaults to https://voucha.ai.
  -h, --help  Show this help
  --version   Show the Worker package version`)
} else if (origin === '--version') {
  console.log(metadata.version)
} else if (origin?.startsWith('-')) {
  console.error('Unknown option. See --help.')
  process.exitCode = 1
} else {
  const samples = await checkPublicCache(new URL(origin ?? 'https://voucha.ai'))
  console.log(JSON.stringify(samples))
  if (samples.some(sample => !sample.passed)) process.exitCode = 1
}
