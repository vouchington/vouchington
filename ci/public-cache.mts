import { appendFileSync } from 'node:fs'
import {
  checkPublicCache,
  findStagingReview,
} from '../cloudflare-worker/scripts/sample-public-cache.mts'

export async function measureCache(target: string, gate: string | undefined, send = fetch) {
  if (target !== 'staging' && target !== 'production') throw new Error('Unknown environment')
  const staging = target === 'staging'
  if (staging && !gate) throw new Error('Missing staging gate credential')
  const origin = new URL(staging ? 'https://staging.voucha.ai' : 'https://voucha.ai')
  const regions = new Set<string>()
  const transport: typeof fetch = async (input, init) => {
    if (!(input instanceof URL) || input.origin !== origin.origin)
      throw new Error('Unexpected target')
    const headers = new Headers(init?.headers)
    if (staging && gate)
      headers.set('authorization', `Basic ${Buffer.from(gate).toString('base64')}`)
    try {
      const response = await send(input, {
        ...init,
        headers,
        redirect: init?.redirect === 'manual' ? 'manual' : 'error',
      })
      regions.add(response.headers.get('cf-ray')?.match(/-([A-Z]{3})$/u)?.[1] ?? 'unknown')
      return response
    } catch {
      // Never print network exceptions, which can contain request details.
      return Response.error()
    }
  }

  // One fixed sample, independent of intermediate outcomes. Each pair drains its own fill.
  const review = staging ? await findStagingReview(transport) : null
  // Discovery is not a cache sample and must not change the region verdict.
  regions.clear()
  const skipped = staging && !review
  const pairs = [
    await checkPublicCache(origin, transport, review),
    await checkPublicCache(origin, transport, review),
    await checkPublicCache(origin, transport, review),
  ]
  const region = regions.size > 1 ? 'mixed' : ([...regions][0] ?? 'unknown')
  const samples = pairs
    .flatMap(pair =>
      pair.map(({ route, audience, first, second }) => `${route} ${audience} ${first}/${second}`),
    )
    .join(', ')
  const failed = pairs[0].some(({ route, audience }) =>
    pairs.every(pair =>
      pair.some(sample => sample.route === route && sample.audience === audience && !sample.passed),
    ),
  )
  const healthy = !skipped && pairs[2].every(sample => sample.passed)
  return {
    samples: `${target} ${region} ${samples}${skipped ? ', review SKIPPED' : ''}`,
    result: failed && regions.size <= 1 ? 'failed' : healthy ? 'healthy' : 'inconclusive',
  }
}

if (import.meta.main) {
  const output = process.env['GITHUB_OUTPUT']
  if (!output) throw new Error('Expected Actions output file')
  try {
    const { samples, result } = await measureCache(
      process.argv[2] ?? '',
      process.env['STAGING_PROBE_BASIC_AUTH_CREDENTIALS'],
    )
    console.log(samples, result)
    appendFileSync(output, `result=${result}\nsamples=${samples}\n`)
  } catch {
    console.error(
      'Cache monitor unavailable. Check environment, staging gate and response streams.',
    )
    process.exitCode = 1
  }
}
