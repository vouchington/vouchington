import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CommunityOnboardingChecklist } from './community-onboarding-checklist'

describe('CommunityOnboardingChecklist', () => {
  it('completes onboarding when another tab acknowledges orientation', () => {
    render(
      <CommunityOnboardingChecklist
        communitySlug='sync'
        hasRules
        automodConfigured
      />,
    )
    expect(screen.getByText('Review queue orientation')).toBeVisible()
    localStorage.setItem('community-mod-onboarding:sync', 'orientation')
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'community-mod-onboarding:sync',
          newValue: 'orientation',
        }),
      )
    })
    expect(screen.queryByText('Review queue orientation')).toBeNull()
  })
})
