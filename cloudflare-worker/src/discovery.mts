import { isPrivateDiscoveryPath } from '@ts-shared/route-classification'

import { getSiteOrigin } from './discovery-origin.mts'
import { appendHeaders } from '@vouchington/edge'
import type { Env } from './types.mts'

type LinkEntry = {
  href: string
  rel: string
  type?: string
  title?: string
}

export function addDiscoveryHeaders(response: Response, requestUrl: URL, env: Env): Response {
  const entries = buildDiscoveryLinkEntries(requestUrl, env)
  if (entries.length === 0) return response
  return appendHeaders(response, [['link', formatLinkHeader(entries)]])
}

function buildDiscoveryLinkEntries(requestUrl: URL, env: Env): LinkEntry[] {
  if (isPrivateDiscoveryPath(requestUrl.pathname) || requestUrl.searchParams.has('apikey')) {
    return []
  }

  return buildSiteLinkEntries(env)
}

function buildSiteLinkEntries(env: Env): LinkEntry[] {
  const siteOrigin = getSiteOrigin(env)
  const entries = [
    {
      href: `${siteOrigin}/llms.txt`,
      rel: 'service-desc',
      type: 'text/markdown',
      title: 'LLM discovery',
    },
    {
      href: `${siteOrigin}/llms-full.txt`,
      rel: 'service-desc',
      type: 'text/markdown',
      title: 'Full LLM discovery',
    },
    {
      href: `${siteOrigin}/.well-known/api-catalog`,
      rel: 'service-desc',
      type: 'application/linkset+json',
      title: 'API catalog',
    },
    {
      href: `${siteOrigin}/sitemap.xml`,
      rel: 'sitemap',
      type: 'application/xml',
      title: 'Sitemap index',
    },
  ]
  if (env.NOINDEX?.toLowerCase() === 'true') {
    return entries.filter(entry => entry.rel !== 'sitemap')
  }
  return entries
}

function formatLinkHeader(entries: LinkEntry[]): string {
  return entries.map(formatLinkEntry).join(', ')
}

function formatLinkEntry(entry: LinkEntry): string {
  const parts = [`<${entry.href}>`, `rel="${escapeLinkParameter(entry.rel)}"`]
  if (entry.type) {
    parts.push(`type="${escapeLinkParameter(entry.type)}"`)
  }
  if (entry.title) {
    parts.push(`title="${escapeLinkParameter(entry.title)}"`)
  }
  return parts.join('; ')
}

function escapeLinkParameter(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}
