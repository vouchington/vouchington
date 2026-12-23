import { describe, expect, it } from 'vitest'
import { findArticleLanding } from './article-landing-registry.mts'
import { ARTICLE_LANDING_TITLE_KEYS } from './article-landing-titles.mts'
import { ARTICLE_LANDING_SLUGS, articleLandingPath } from './article-landings.mts'
import { isLandingMarkdownPath, LANDING_PATHS } from './landing-paths.mts'

describe('article landing pages', () => {
  it('has fourteen distinct pages', () => {
    expect(new Set(ARTICLE_LANDING_SLUGS).size).toBe(14)
    expect(new Set(LANDING_PATHS).size).toBe(LANDING_PATHS.length)
  })

  it.each(ARTICLE_LANDING_SLUGS)('publishes %s with working links to other landing pages', slug => {
    const landing = findArticleLanding(slug)

    expect(landing?.title).toBe(ARTICLE_LANDING_TITLE_KEYS[slug])
    expect(isLandingMarkdownPath(`/md${articleLandingPath(slug)}`)).toBe(true)
    expect(landing?.related.length).toBeGreaterThan(0)
    for (const { href } of landing?.related ?? []) {
      expect(LANDING_PATHS).toContain(href)
      expect(href).not.toBe(articleLandingPath(slug))
    }
  })

  it('rejects unknown terms', () => {
    expect(findArticleLanding('create')).toBeUndefined()
  })
})
