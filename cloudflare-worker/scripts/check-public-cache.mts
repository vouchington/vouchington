// The private operator supplies the trusted HTTPS origin and, on staging, the gate header.
// Do not pass cookies, application credentials, synthetic faults or cache-busting query strings.
const routes = [
  { name: 'home', path: '/', type: 'text/html' },
  { name: 'countries', path: '/api/v1/countries', type: 'application/json' },
] as const

export async function checkPublicCache(origin: URL, send: typeof fetch = fetch) {
  if (origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`) {
    throw new Error('Expected a bare HTTPS origin')
  }
  return Promise.all(
    routes.map(async route => {
      async function sample() {
        const response = await send(new URL(route.path, origin), {
          headers: {
            'user-agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'accept-language': 'en',
            accept: route.type,
          },
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        })
        // Drain the stream so the platform can finish a cold fill before the second request.
        if (response.body) await response.body.pipeTo(new WritableStream())
        if (
          response.status !== 200 ||
          !response.headers.get('content-type')?.startsWith(route.type)
        )
          return 'ERROR'
        if (response.headers.has('x-voucha-bot-tier')) return 'BOT'
        if (response.headers.get('x-voucha-cache') === 'BYPASS') return 'BYPASS'
        const result = response.headers.get('x-voucha-cache-result')
        return result === 'HIT' || result === 'MISS' || result === 'REJECTED' ? result : 'UNKNOWN'
      }
      const first = await sample()
      const second = await sample()
      return {
        route: route.name,
        first,
        second,
        passed: (first === 'MISS' || first === 'HIT') && second === 'HIT',
      }
    }),
  )
}

if (import.meta.main) {
  const samples = await checkPublicCache(new URL(process.argv[2] ?? 'https://voucha.ai'))
  console.log(JSON.stringify(samples))
  if (samples.some(sample => !sample.passed)) process.exitCode = 1
}
