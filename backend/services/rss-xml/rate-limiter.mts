import { getRateLimitIp } from '@ts-shared/utils/rate-limit-ip'
import { RateLimiter } from '@data-stores/valkey-rate-limiter'

// 3 requests per minute per identity (API key or anon IP) + per IP (threshold=4 means the 4th request is rejected)
const rssRateLimiter = new RateLimiter({ prefix: 'rss', ttlSeconds: 60 })
const RSS_RATE_LIMIT_THRESHOLD = 4

// Cap attempts before creating any list-specific key or reading the primary. The
// shared Valkey limiter reports storage errors and fails open for this public read.
export async function checkListRssRateLimit(
  ip: string,
  listId: string,
  limits: { perList: number; perClient: number },
) {
  const client = `anon:${getRateLimitIp(ip)}:rss-list`
  const overall = await rssRateLimiter.consume([client], {
    threshold: limits.perClient + 1,
    cost: 1,
  })
  if (overall.limited) return overall
  return rssRateLimiter.consume([`${client}:${listId}`], { threshold: limits.perList + 1, cost: 1 })
}

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

export async function checkRssRateLimit(
  primaryId: string,
  ip: string | undefined,
  route: string,
): Promise<boolean> {
  // Skip secondary IP key when primaryId already encodes the IP (anon requests)
  const isAnonIpIdentity = typeof ip === 'string' && primaryId === `anon:${ip}`
  const includeIp = typeof ip === 'string' && !LOOPBACK_IPS.has(ip) && !isAnonIpIdentity
  const network = ip && getRateLimitIp(ip)
  const rateLimitIds = [
    isAnonIpIdentity ? `anon:${network}:${route}` : `${primaryId}:${route}`,
    includeIp ? `ip:${network}:${route}` : '',
  ].filter(Boolean)
  const { limited } = await rssRateLimiter.addAndCheck(rateLimitIds, RSS_RATE_LIMIT_THRESHOLD)
  return limited
}
