import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { DomainTrustBadge } from './domain-trust-badge'

describe('DomainTrustBadge', () => {
  it('names the level of trust in Spanish', () => {
    mergeMessages('es', esMessages)
    render(
      <UiLocaleProvider uiLocale='es'>
        <DomainTrustBadge
          scoreNet={-5}
          countUp={1}
          countDown={6}
        />
      </UiLocaleProvider>,
    )
    expect(screen.getByText('No confiable')).toBeInTheDocument()
  })

  it('renders Trusted label for trusted domain', () => {
    render(
      <DomainTrustBadge
        scoreNet={5}
        countUp={7}
        countDown={2}
      />,
    )
    const label = screen.getByText('Trusted')
    expect(label).toBeInTheDocument()
  })

  it('renders Neutral label for neutral domain', () => {
    render(
      <DomainTrustBadge
        scoreNet={1}
        countUp={2}
        countDown={1}
      />,
    )
    expect(screen.getByText('Neutral')).toBeInTheDocument()
  })

  it('renders Distrusted label for distrusted domain', () => {
    render(
      <DomainTrustBadge
        scoreNet={-5}
        countUp={1}
        countDown={6}
      />,
    )
    expect(screen.getByText('Distrusted')).toBeInTheDocument()
  })

  it('renders Unrated label when no votes', () => {
    render(
      <DomainTrustBadge
        scoreNet={0}
        countUp={0}
        countDown={0}
      />,
    )
    expect(screen.getByText('Unrated')).toBeInTheDocument()
  })

  it('renders a link to domain page when hostname is provided', () => {
    render(
      <DomainTrustBadge
        scoreNet={5}
        countUp={7}
        countDown={2}
        hostname='example.com'
      />,
    )
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('/domain/example.com')
  })

  it('does not render a link when no hostname is provided', () => {
    render(
      <DomainTrustBadge
        scoreNet={5}
        countUp={7}
        countDown={2}
      />,
    )
    expect(screen.queryByRole('link')).toBeNull()
  })
})
