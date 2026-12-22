import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { TopicDescriptionAside } from '@/components/topics/topic-description-aside'
import type { TopicContentUpdate } from '@/types/topics'
import type { useTranslations } from '@/lib/i18n/use-translations'
import {
  enMessages,
  esMessages,
  frMessages,
  ptMessages,
} from '@ts-shared/test-helpers/locale-catalogs.mts'

import '@/test-helpers/components/shared/markdown-highlighter.mock-support'

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
      ),
    }) as unknown as typeof import('next/link'),
)

function makeContentUpdate(overrides?: Partial<TopicContentUpdate>): TopicContentUpdate {
  return {
    updated_at: '2026-05-05T00:00:00.000Z',
    updated_by: { account_type: null, id: 'user-1', username: 'jong', display_account: null },
    ...overrides,
  }
}

describe('TopicDescriptionAside', () => {
  let t: ReturnType<typeof useTranslations>

  beforeAll(async () => {
    t = createTranslator('en', enMessages)
  })

  it('renders the about card with markdown content', () => {
    render(
      <TopicDescriptionAside
        t={t}
        uiLocale='en'
        html='<table><tbody><tr><td><a href="https://example.org/">Wide</a></td></tr></tbody></table>'
        topicName={'a'.repeat(255)}
      />,
    )

    expect(screen.getByRole('heading', { name: `About ${'a'.repeat(255)}` })).toBeVisible()
    const table = screen.getByRole('table')
    expect(table).toHaveTextContent('Wide')
    expect(table).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('link', { name: 'Wide' }).getAttribute('href')).toContain('utm_source=')
  })

  it('renders the updated-by line alongside the description', () => {
    render(
      <TopicDescriptionAside
        t={t}
        uiLocale='en'
        html='<p>About content</p>'
        topicName='Trade'
        contentUpdate={makeContentUpdate()}
      />,
    )

    expect(screen.getByText('About Trade')).toBeInTheDocument()
    expect(screen.getByText('About content')).toBeInTheDocument()
    expect(screen.getByText(/Updated on May 5, 2026 by/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'jong' })
    expect(link).toHaveAttribute('href', '/user/jong')
  })

  it('passes detected topic content language to markdown content', () => {
    render(
      <TopicDescriptionAside
        t={t}
        uiLocale='en'
        html='<p>A propos</p>'
        topicName='Trade'
        contentLanguage='fr'
      />,
    )

    expect(screen.getByText('A propos').parentElement).toHaveAttribute('lang', 'fr')
  })

  it('prefers display_account.name over username for the updater link', () => {
    render(
      <TopicDescriptionAside
        t={t}
        uiLocale='en'
        html=''
        topicName='Trade'
        contentUpdate={makeContentUpdate({
          updated_by: {
            account_type: null,
            id: 'user-1',
            username: 'jong',
            display_account: { name: 'Jong M.' },
          },
        })}
      />,
    )

    expect(screen.getByRole('link', { name: 'Jong M.' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'jong' })).not.toBeInTheDocument()
  })

  it('renders the card with only the updated-by line when there is no html', () => {
    render(
      <TopicDescriptionAside
        t={t}
        uiLocale='en'
        html=''
        topicName='Trade'
        contentUpdate={makeContentUpdate()}
      />,
    )

    expect(screen.getByText('About Trade')).toBeInTheDocument()
    expect(document.querySelector('.markdown-content')).not.toBeInTheDocument()
    expect(screen.getByText(/Updated on May 5, 2026 by/)).toBeInTheDocument()
  })

  it.each([
    ['en', enMessages, 'Updated on Jan 15, 2026 by'],
    ['es', esMessages, 'Actualizado el 15 ene 2026 por'],
    ['fr', frMessages, 'Mis à jour le 15 janv. 2026 par'],
    ['pt', ptMessages, 'Atualizado em 15 de jan. de 2026 por'],
  ] as const)(
    'formats the update date in the %s UI locale on the UTC day',
    (locale, messages, text) => {
      render(
        <TopicDescriptionAside
          t={createTranslator(locale, messages)}
          uiLocale={locale}
          html=''
          topicName='Trade'
          contentUpdate={makeContentUpdate({ updated_at: '2026-01-15T23:30:00.000Z' })}
        />,
      )

      expect(screen.getByText(text, { exact: false })).toBeInTheDocument()
    },
  )

  it('returns null when there is neither html nor a content update', () => {
    const { container } = render(
      <TopicDescriptionAside
        t={t}
        uiLocale='en'
        html=''
        topicName='Trade'
        contentUpdate={null}
      />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
