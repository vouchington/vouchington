import { describe, expect, it } from 'vitest'
import { experienceCreateHref, experienceLandingCopy } from './experience-landing-copy.mts'
import { experienceLandingTitleKey } from './experience-landing-titles.mts'
import {
  EXPERIENCE_LANDING_PATHS,
  findExperienceLandingSlug,
  isExperienceLandingMarkdownPath,
} from './experience-landings.mts'

describe('experience landing guides', () => {
  it('admits only the published Markdown paths', () => {
    expect(EXPERIENCE_LANDING_PATHS).toHaveLength(11)
    expect(isExperienceLandingMarkdownPath('/md/explore/credit-card-data-points')).toBe(true)
    expect(isExperienceLandingMarkdownPath('/md/experiences/credit-card-data-points')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/md/experiences/credit-cards')).toBe(false)
    expect(EXPERIENCE_LANDING_PATHS).toContain('/explore/citizenship-visas')
    expect(findExperienceLandingSlug('credit-cards')).toBe('credit-cards')
    expect(findExperienceLandingSlug('create')).toBeUndefined()
    expect(isExperienceLandingMarkdownPath('/md/explore/credit-cards')).toBe(true)
    expect(isExperienceLandingMarkdownPath('/md/explore/create')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/md/explore/credit-cards/extra')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/explore/credit-cards')).toBe(false)
  })

  it('recognizes encoded guide slugs without accepting malformed or unknown paths', () => {
    expect(isExperienceLandingMarkdownPath('/md/explore/%63redit-cards')).toBe(true)
    expect(isExperienceLandingMarkdownPath('/md/explore/%63reate')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/md/explore/credit-cards%2Fextra')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/md/explore/%ZZ')).toBe(false)
  })

  it('points a search page at its guide and the posting form for its template', () => {
    const copy = experienceLandingCopy('visa-processing-times', key => key)

    expect(copy.guideSlug).toBe('citizenship-visas')
    expect(copy.guideLink).toEqual({
      href: '/explore/citizenship-visas',
      label: 'shared.experienceLanding.citizenshipVisas.title',
    })
    expect(experienceCreateHref('citizenship_visa')).toBe(
      '/experiences/create?template=citizenship_visa',
    )
  })

  it('loads the vertical and shared catalog entries for a guide', () => {
    const translated: Record<string, string> = {
      'shared.experienceLanding.creditCards.title': 'Card applications',
      'shared.experienceLanding.creditCards.description': 'Application outcomes',
      'shared.experienceLanding.creditCards.details': 'Application context',
      'shared.experienceLanding.creditCards.outcome': 'Issuer response',
      'shared.experienceLanding.creditCards.example': 'A sample application',
      'shared.experienceLanding.shared.whatIsExperience': 'A first-hand account',
      'shared.experienceLanding.shared.explainerTitle': 'About experiences',
      'shared.experienceLanding.shared.whatToShare': 'Details to include',
      'shared.experienceLanding.shared.privacy': 'Leave out private details',
      'shared.experienceLanding.shared.exampleHeading': 'Example',
      'shared.experienceLanding.shared.browse': 'Browse accounts',
      'shared.experienceLanding.shared.share': 'Share yours',
    }
    expect(experienceLandingTitleKey('credit-cards')).toBe(
      'shared.experienceLanding.creditCards.title',
    )
    expect(experienceLandingCopy('credit-cards', key => translated[key] ?? '')).toEqual({
      title: 'Card applications',
      guideSlug: 'credit-cards',
      guideLink: undefined,
      share: 'Share yours',
      description: 'Application outcomes',
      details: 'Application context',
      outcome: 'Issuer response',
      example: 'A sample application',
      whatIsExperience: 'A first-hand account',
      explainerTitle: 'About experiences',
      whatToShare: 'Details to include',
      privacy: 'Leave out private details',
      exampleHeading: 'Example',
      browse: 'Browse accounts',
    })
  })
})
