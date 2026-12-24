import { describe, expect, it } from 'vitest'
import { experienceCreateHref, experienceListHref } from './experience-links.mts'
import { latestExperiencesCopy } from './latest-experiences.mts'

describe('latest experiences', () => {
  it('sends readers to the list and the form for the same template', () => {
    expect(experienceListHref('citizenship_visa')).toBe('/experiences?template=citizenship_visa')
    expect(experienceCreateHref('citizenship_visa')).toBe(
      '/experiences/create?template=citizenship_visa',
    )
  })

  it('uses its own label for each action, apart from the guide links', () => {
    expect(
      latestExperiencesCopy(key => key.replace('shared.experienceLanding.shared.', '')),
    ).toEqual({
      heading: 'latest',
      viewAll: 'viewAll',
      empty: 'latestEmpty',
      shareFirst: 'shareFirst',
    })
  })
})
