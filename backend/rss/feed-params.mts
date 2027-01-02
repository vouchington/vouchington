import { getExpectedOrigin } from '@modules/api-utils/get-expected-origin'
import type { Context } from '@jongleberry/api-server'
import { RSS_FEED_PARAMS, RSS_NORMALIZED_HEADER } from '@ts-shared/cache/rss-feed-params'

type FeedPath = keyof typeof RSS_FEED_PARAMS
type FeedParams<Path extends FeedPath> = Record<
  (typeof RSS_FEED_PARAMS)[Path][number],
  string | undefined
>

/** Reads the parameters a feed lists. A repeated key arrives as an array, and no feed accepts one. */
export function readFeedParams<Path extends FeedPath>(ctx: Context, path: Path): FeedParams<Path> {
  return Object.fromEntries(
    RSS_FEED_PARAMS[path].map(name => {
      const value: unknown = ctx.query[name]
      if (value === undefined || typeof value === 'string') return [name, value]
      return ctx.throw(400, `Send ${name} only once`)
    }),
  ) as FeedParams<Path>
}

/** Splits a comma-separated list of topic slugs, sorted so equal lists share a cache entry. */
export function splitFeedSlugs(value: string | undefined): string[] | undefined {
  return value
    ?.split(',')
    .flatMap(slug => (slug.trim() ? [slug.trim()] : []))
    .toSorted()
}

export function originalFeedUrl(ctx: Context): string {
  if (ctx.req.headers[RSS_NORMALIZED_HEADER]) return ''
  return getExpectedOrigin(ctx.req) + ctx.req.url
}
