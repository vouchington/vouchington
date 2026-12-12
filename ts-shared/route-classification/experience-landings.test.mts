import { describe, expect, it } from 'vitest'
import { experienceLandingCopy } from './experience-landing-copy.mts'
import { experienceLandingTitleKey } from './experience-landing-titles.mts'
import {
  EXPERIENCE_LANDING_PATHS,
  findExperienceLandingSlug,
  isExperienceLandingMarkdownPath,
} from './experience-landings.mts'

describe('experience landing guides', () => {
  it('admits only the published Markdown paths', () => {
    expect(EXPERIENCE_LANDING_PATHS).toHaveLength(8)
    expect(isExperienceLandingMarkdownPath('/md/explore/credit-card-data-points')).toBe(true)
    expect(isExperienceLandingMarkdownPath('/md/experiences/credit-card-data-points')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/md/explore/credit-cards')).toBe(false)
    expect(EXPERIENCE_LANDING_PATHS).toContain('/experiences/citizenship-visas')
    expect(findExperienceLandingSlug('credit-cards')).toBe('credit-cards')
    expect(findExperienceLandingSlug('create')).toBeUndefined()
    expect(isExperienceLandingMarkdownPath('/md/experiences/credit-cards')).toBe(true)
    expect(isExperienceLandingMarkdownPath('/md/experiences/create')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/md/experiences/credit-cards/extra')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/experiences/credit-cards')).toBe(false)
  })

  it('recognizes encoded guide slugs without accepting malformed or unknown paths', () => {
    expect(isExperienceLandingMarkdownPath('/md/experiences/%63redit-cards')).toBe(true)
    expect(isExperienceLandingMarkdownPath('/md/experiences/%63reate')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/md/experiences/credit-cards%2Fextra')).toBe(false)
    expect(isExperienceLandingMarkdownPath('/md/experiences/%ZZ')).toBe(false)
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
    }
    expect(experienceLandingTitleKey('credit-cards')).toBe(
      'shared.experienceLanding.creditCards.title',
    )
    expect(experienceLandingCopy('credit-cards', key => translated[key] ?? '')).toEqual({
      title: 'Card applications',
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
