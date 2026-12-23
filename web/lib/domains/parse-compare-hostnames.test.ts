import { describe, expect, it } from 'vitest'
import { parseCompareHostnames } from './parse-compare-hostnames'

describe('parseCompareHostnames', () => {
  it('keeps hostnames as written, once each', () => {
    expect(parseCompareHostnames(' Example.com ,test.org,,test.org')).toEqual([
      'Example.com',
      'test.org',
    ])
  })

  it('takes the hostname of a web address', () => {
    expect(parseCompareHostnames('https://github.com/x?y=1,example.com')).toEqual([
      'github.com',
      'example.com',
    ])
  })

  it.each(['not a host', 'x_y', 'user@h.com', '[::1]', 'https://[::1]/', 'https://', 'a/b'])(
    'leaves out %s',
    value => {
      expect(parseCompareHostnames(`${value},example.com`)).toEqual(['example.com'])
    },
  )

  it('stops at ten hostnames', () => {
    const many = Array.from({ length: 12 }, (_, index) => `site${index}.com`)
    expect(parseCompareHostnames(many.join(','))).toEqual(many.slice(0, 10))
  })
})
