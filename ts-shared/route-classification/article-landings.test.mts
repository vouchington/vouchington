import { describe, expect, it } from 'vitest'
import { articleLandingCopy } from './article-landing-copy.mts'
import { whyVouchaLanding } from './article-landing-pages/why-voucha.mts'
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

  it('translates every label and keeps link targets', () => {
    const copy = articleLandingCopy(whyVouchaLanding, key => `fr:${key}`)

    expect(copy.title).toBe('fr:shared.articleLanding.whyVoucha.title')
    expect(copy.sections).toHaveLength(4)
    expect(copy.sections[0]).toEqual({
      heading: 'fr:shared.articleLanding.whyVoucha.heading1',
      body: 'fr:shared.articleLanding.whyVoucha.body1',
    })
    expect(copy.primary).toEqual({
      audience: 'signed-out',
      href: '/',
      label: 'fr:shared.articleLanding.shared.getStarted',
    })
    expect(copy.related[0]).toEqual({
      href: '/explore/voucha-vs-reddit',
      label: 'fr:shared.articleLanding.vouchaVsReddit.title',
    })
  })

  it.each([
    'families',
    'credit-card-churning',
    'chase-5-24-rule',
    'first-rewards-credit-card',
    'credit-card-annual-fee',
  ])('links %s to the experiences its copy tells people to read', slug => {
    expect(findArticleLanding(slug)?.secondary.href).toBe('/experiences')
  })

  it('rejects unknown terms', () => {
    expect(findArticleLanding('create')).toBeUndefined()
  })
})
