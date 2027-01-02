import { describe, expect, it } from 'vitest'
import { parseWebSearchQuery, reverseHostnameLabels } from './site-operator.mts'

describe('parseWebSearchQuery', () => {
  it.each([
    ['travel cards', 'travel cards', null],
    ['site:example.com travel', 'travel', 'example.com'],
    ['travel site:example.com cards', 'travel cards', 'example.com'],
    ['travel site: example.com', 'travel', 'example.com'],
    ['SITE:WWW.Example.com', '', 'example.com'],
    ['site:https://blog.example.com/path travel', 'travel', 'blog.example.com'],
    // Not a public hostname, so it stays text instead of silently searching everywhere.
    ['site:localhost travel', 'site:localhost travel', null],
    ['site:nonsense travel', 'site:nonsense travel', null],
    ['website:example.com', 'website:example.com', null],
  ])('reads %s', (query, text, site) => {
    expect(parseWebSearchQuery(query)).toEqual({ text, site })
  })

  it('reverses labels as the hostname table stores them', () => {
    expect(reverseHostnameLabels('blog.example.com')).toBe('com.example.blog')
  })
})
