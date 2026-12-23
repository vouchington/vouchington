import type { Context } from '@jongleberry/api-server'

/** Reads one feed parameter. A repeated key arrives as an array, and no feed parameter accepts one. */
export function readFeedParam(ctx: Context, name: string): string | undefined {
  const value: unknown = ctx.query[name]
  if (value === undefined || typeof value === 'string') return value
  return ctx.throw(400, `Send ${name} only once`)
}

/** Reads a comma-separated list of topic slugs, sorted so equal lists share a cache entry. */
export function readFeedSlugs(ctx: Context, name: string): string[] | undefined {
  return readFeedParam(ctx, name)
    ?.split(',')
    .flatMap(slug => (slug.trim() ? [slug.trim()] : []))
    .toSorted()
}
