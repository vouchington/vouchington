import { describe, expect, it } from 'vitest'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { config } from '../proxy'
import { shouldBypassProxyPath } from '@/lib/utils/routes'

const PATHS = [
  '/',
  '/discussions',
  '/profile/settings',
  '/login',
  '/robots.txt',
  '/llms.txt',
  '/_next',
  '/_next/',
  '/_next/static/chunks/main.js',
  '/_next/image',
  '/_next/data/build/index.json',
  '/favicon.ico',
  '/favicon.ico/extra',
  '/storybook',
  '/storybook/',
  '/storybook/iframe.html',
  '/storybookish',
  '/images/logo.png',
  '/fonts/a.woff2',
  '/manifest.webmanifest',
  '/static/app.css',
  '/static/app.js.map',
  '/page.html',
  '/a.avif',
  '/a.bmp',
  '/a.gif',
  '/a.jpg',
  '/a.jpeg',
  '/a.mjs',
  '/a.svg',
  '/a.webp',
  '/a.woff',
  '/api',
  '/api/',
  '/api/v1/session',
  '/api/x.json',
  '/api/v1/img.png',
  '/infra/health',
  '/infra/x.json',
  '/sitemaps/a.xml',
  '/sitemaps/a.txt',
  '/sitemap.xml',
  '/sitemap.xml/x',
  '/authorize',
  '/register',
  '/revoke',
  '/token',
]

describe('proxy config.matcher', () => {
  it.each([
    '/url/https%3A%2F%2Fexample.com%2Ffeed.json',
    '/url/https%3A%2F%2Fexample.com%2Fimage.png',
  ])('runs the proxy for the URL detail page %s', path => {
    expect(unstable_doesMiddlewareMatch({ config, url: `http://localhost${path}` })).toBe(true)
    expect(shouldBypassProxyPath(path)).toBe(false)
  })

  it.each(PATHS)('matches %s exactly when the runtime bypass does not skip it', path => {
    expect(unstable_doesMiddlewareMatch({ config, url: `http://localhost${path}` })).toBe(
      !shouldBypassProxyPath(path),
    )
  })

  // The matcher's extension list is case-sensitive (path-to-regexp has no inline flags), while
  // shouldBypassProxyPath is case-insensitive. The matcher may only be a superset: such paths
  // still reach the proxy, where the runtime bypass skips them.
  it.each(['/images/LOGO.PNG', '/robots.TXT'])('%s is never skipped when it must run', path => {
    const matches = unstable_doesMiddlewareMatch({ config, url: `http://localhost${path}` })
    expect(shouldBypassProxyPath(path)).toBe(true)
    expect(matches).toBe(true)
  })
})
