import { describe, it, expect } from 'vitest'
import { POST_PAGE_SEGMENTS } from '@ts-shared/utils/post-paths'
import {
  postRouteConfigs,
  topicRouteConfigs,
  getPostSlugFromType,
  getPostTypeFromSlug,
} from '../route-configs'

describe.each([
  ['postRouteConfigs', postRouteConfigs] as const,
  ['topicRouteConfigs', topicRouteConfigs] as const,
])('%s', (_name, configs) => {
  it('all entries have non-empty title', () => {
    const missingTitles: string[] = []
    for (const [key, config] of Object.entries(configs)) {
      if (config.title.length === 0) missingTitles.push(key)
    }
    expect(missingTitles).toEqual([])
  })

  it('all entries have non-empty description', () => {
    const missingDescriptions: string[] = []
    for (const [key, config] of Object.entries(configs)) {
      if (config.description.length === 0) missingDescriptions.push(key)
    }
    expect(missingDescriptions).toEqual([])
  })

  it('no title or description contains "credit card"', () => {
    const creditCardMentions: Array<{ key: string; field: 'title' | 'description' }> = []
    for (const [key, config] of Object.entries(configs)) {
      if (config.title.toLowerCase().includes('credit card')) {
        creditCardMentions.push({ key, field: 'title' })
      }
      if (config.description.toLowerCase().includes('credit card')) {
        creditCardMentions.push({ key, field: 'description' })
      }
    }
    expect(creditCardMentions).toEqual([])
  })
})

describe('postRouteConfigs post types', () => {
  it('articles uses article post type', () => {
    expect(postRouteConfigs.articles.postTypes).toEqual(['article'])
  })

  it('blog uses blog_post post type', () => {
    expect(postRouteConfigs.blog.postTypes).toEqual(['blog_post'])
  })

  it('discussions uses discussion post type', () => {
    expect(postRouteConfigs.discussions.postTypes).toEqual(['discussion'])
  })

  it('stories uses story post type', () => {
    expect(postRouteConfigs.stories.postTypes).toEqual(['story'])
  })
})

describe('getPostTypeFromSlug', () => {
  it('story slug maps to story type', () => {
    expect(getPostTypeFromSlug('story')).toBe('story')
  })

  it('unknown slug returns undefined', () => {
    expect(getPostTypeFromSlug('unknown')).toBeUndefined()
  })
})

// The route config keeps a literal list, because the finite-enum check compares it with the pages.
describe('post page segments', () => {
  it('match the shared map in both directions', () => {
    const types = Object.keys(POST_PAGE_SEGMENTS) as Array<keyof typeof POST_PAGE_SEGMENTS>
    expect(types.map(getPostSlugFromType)).toEqual(Object.values(POST_PAGE_SEGMENTS))
    expect(types.map(type => getPostTypeFromSlug(POST_PAGE_SEGMENTS[type]))).toEqual(types)
  })
})
