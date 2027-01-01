// The private operator supplies the trusted HTTPS origin and, on staging, the gate header.
// Do not pass cookies, application credentials, synthetic faults or cache-busting query strings.
const routes = [
  { name: 'explore', path: '/explore', type: 'text/html' },
  { name: 'countries', path: '/api/v1/countries', type: 'application/json' },
  { name: 'home', path: '/', type: 'text/html' },
] as const

const agents = {
  anon: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  bot: 'VouchaCacheMonitorbot/1.0',
}

// Resolve once per staging run. Only the fixed route label goes into the report.
export async function findStagingReview(send: typeof fetch): Promise<string | null> {
  try {
    const response = await send(
      new URL('https://staging.voucha.ai/api/v1/posts?post_types=review&limit=1'),
      {
        headers: { 'user-agent': agents.anon, 'accept-language': 'en', accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      },
    )
    if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
      await response.body?.cancel()
      return null
    }
    const data: unknown = await response.json()
    if (
      !data ||
      typeof data !== 'object' ||
      !('posts' in data) ||
      !data.posts ||
      typeof data.posts !== 'object'
    )
      return null
    const posts: unknown[] = Object.values(data.posts)
    for (const post of posts) {
      if (
        post &&
        typeof post === 'object' &&
        'post_type' in post &&
        post.post_type === 'review' &&
        'slug' in post &&
        typeof post.slug === 'string' &&
        /^[a-z0-9_-]+$/iu.test(post.slug)
      )
        return post.slug
    }
  } catch {
    // Network and JSON errors can include URLs or private response content.
    return null
  }
  return null
}

export async function checkPublicCache(
  origin: URL,
  send: typeof fetch = fetch,
  reviewSlug?: string | null,
) {
  if (origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`) {
    throw new Error('Expected a bare HTTPS origin')
  }
  const targets = reviewSlug
    ? [
        ...routes,
        { name: 'review', path: `/review/${encodeURIComponent(reviewSlug)}`, type: 'text/html' },
      ]
    : routes
  return Promise.all(
    targets.flatMap(route =>
      (['anon', 'bot'] as const).map(async audience => {
        async function sample() {
          const response = await send(new URL(route.path, origin), {
            headers: {
              'user-agent': agents[audience],
              'accept-language': 'en',
              accept: route.type,
            },
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
          })
          // Drain the stream so the platform can finish a cold fill before the second request.
          try {
            if (response.body) await response.body.pipeTo(new WritableStream())
          } catch {
            return 'ERROR'
          }
          if (
            response.status !== 200 ||
            !response.headers.get('content-type')?.startsWith(route.type)
          )
            return 'ERROR'
          const tier = response.headers.get('x-voucha-bot-tier')
          if (audience === 'anon' ? tier !== null : tier !== 'known' && tier !== 'unknown')
            return 'WRONG_AUDIENCE'
          if (response.headers.get('x-voucha-cache') === 'BYPASS') return 'BYPASS'
          const result = response.headers.get('x-voucha-cache-result')
          return result === 'HIT' || result === 'MISS' || result === 'REJECTED' ? result : 'UNKNOWN'
        }
        const first = await sample()
        const second = await sample()
        return {
          route: route.name,
          audience,
          first,
          second,
          passed: (first === 'MISS' || first === 'HIT') && second === 'HIT',
        }
      }),
    ),
  )
}
