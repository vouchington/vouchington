import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PlatformStatsBar } from '../platform-stats-bar'
import type { PlatformStatsViewModel } from '@/lib/view-models/homepage-view-models'

function makeStats(overrides: Partial<PlatformStatsViewModel> = {}): PlatformStatsViewModel {
  return {
    topic_count: 24,
    review_count: 12,
    experience_count: 1250,
    hostname_count: 9,
    ...overrides,
  }
}

const t = createTranslator('en', enMessages)

describe('PlatformStatsBar', () => {
  it('renders nothing without platform stats data', () => {
    const { container } = render(
      <PlatformStatsBar
        t={t}
        uiLocale='en'
        data={null}
      />,
    )

    expect(container.firstChild).toBeNull()
  })

  it('hides stats below the visibility threshold', () => {
    render(
      <PlatformStatsBar
        t={t}
        uiLocale='en'
        data={makeStats({
          experience_count: 4,
          hostname_count: 0,
          review_count: 3,
          topic_count: 5,
        })}
      />,
    )

    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('Topics')).toBeInTheDocument()
    expect(screen.queryByText('Experiences')).toBeNull()
    expect(screen.queryByText('Trusted Domains')).toBeNull()
    expect(screen.queryByText('Reviews')).toBeNull()
  })

  it('renders nothing when every stat is below the visibility threshold', () => {
    const { container } = render(
      <PlatformStatsBar
        t={t}
        uiLocale='en'
        data={makeStats({
          topic_count: 0,
          review_count: 0,
          experience_count: 0,
          hostname_count: 0,
        })}
      />,
    )

    expect(container.firstChild).toBeNull()
  })

  it('renders visible stats with compact number formatting', () => {
    render(
      <PlatformStatsBar
        t={t}
        uiLocale='en'
        data={makeStats()}
      />,
    )

    expect(screen.getByText('1.3K')).toBeInTheDocument()
    expect(screen.getByText('Experiences')).toBeInTheDocument()
    expect(screen.getByText('24')).toBeInTheDocument()
    expect(screen.getByText('Topics')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('Reviews')).toBeInTheDocument()
    expect(screen.getByText('9')).toBeInTheDocument()
    expect(screen.getByText('Trusted Domains')).toBeInTheDocument()
  })
})
