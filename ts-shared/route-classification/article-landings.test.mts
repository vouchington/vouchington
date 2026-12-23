import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { articleLandingCopy } from './article-landing-copy.mts'
import { vouchingtonLanding } from './article-landing-pages/vouchington.mts'
import { findArticleLanding } from './article-landing-registry.mts'
import { ARTICLE_LANDING_TITLE_KEYS } from './article-landing-titles.mts'
import {
  ARTICLE_LANDING_SLUGS,
  articleLandingPath,
  EXPLORE_INDEX_PATH,
} from './article-landings.mts'
import { experienceLandingCopy } from './experience-landing-copy.mts'
import { EXPERIENCE_LANDING_SLUGS } from './experience-landings.mts'
import { EXPLORE_GROUPS } from './explore-index.mts'
import { isLandingMarkdownPath, LANDING_PATHS } from './landing-paths.mts'

describe('article landing pages', () => {
  it('gives every page one address', () => {
    expect(ARTICLE_LANDING_SLUGS.length).toBeGreaterThan(0)
    expect(new Set(LANDING_PATHS).size).toBe(LANDING_PATHS.length)
  })

  it.each(ARTICLE_LANDING_SLUGS)('publishes %s with working links to other landing pages', slug => {
    const landing = findArticleLanding(slug)

    expect(landing?.title).toBe(ARTICLE_LANDING_TITLE_KEYS[slug])
    expect(isLandingMarkdownPath(`/md${articleLandingPath(slug)}`)).toBe(true)
    expect(landing?.related.length).toBeGreaterThan(0)
    for (const { href } of landing?.related ?? []) {
      const article = href.startsWith('/article/')
        ? new URL(`../../articles/${href.slice('/article/'.length)}.md`, import.meta.url)
        : null
      expect(article ? existsSync(article) : LANDING_PATHS.includes(href)).toBe(true)
      expect(href).not.toBe(articleLandingPath(slug))
    }
  })

  it('lists every landing page once in the explore index', () => {
    const listed = EXPLORE_GROUPS.flatMap(({ pages }) => pages.map(({ href }) => href))

    expect([EXPLORE_INDEX_PATH, ...listed].toSorted()).toEqual([...LANDING_PATHS].toSorted())
    expect(isLandingMarkdownPath('/md/explore')).toBe(true)
    expect(isLandingMarkdownPath('/md/explorer')).toBe(false)
  })

  it.each(ARTICLE_LANDING_SLUGS)('describes %s in the explore index as its page does', slug => {
    const entry = EXPLORE_GROUPS.flatMap(({ pages }) => [...pages]).find(
      ({ href }) => href === articleLandingPath(slug),
    )
    const landing = findArticleLanding(slug)

    expect(entry).toEqual({
      href: articleLandingPath(slug),
      title: landing?.title,
      description: landing?.description,
    })
  })

  it.each(EXPERIENCE_LANDING_SLUGS)('describes %s in the explore index as its page does', slug => {
    const { title, description } = experienceLandingCopy(slug, key => key)

    expect(EXPLORE_GROUPS.flatMap(({ pages }) => [...pages])).toContainEqual({
      href: `/explore/${slug}`,
      title,
      description,
    })
  })

  it('translates every label and keeps link targets', () => {
    const copy = articleLandingCopy(vouchingtonLanding, key => `fr:${key}`)

    expect(copy.title).toBe('fr:shared.articleLanding.vouchington.title')
    expect(copy.sections).toHaveLength(6)
    expect(copy.sections[0]).toEqual({
      heading: 'fr:shared.articleLanding.vouchington.heading1',
      body: 'fr:shared.articleLanding.vouchington.body1',
    })
    expect(copy.primary).toEqual({
      audience: 'signed-out',
      href: '/',
      label: 'fr:shared.articleLanding.shared.getStarted',
    })
    expect(copy.related[0]).toEqual({
      href: '/explore/communities',
      label: 'fr:shared.articleLanding.communities.title',
    })
  })

  it.each([
    'home-and-family',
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
