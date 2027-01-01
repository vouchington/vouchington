import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { RssBookmarkTypeFilter } from './rss-bookmark-type-filter'

vi.mock(
  import('next/navigation'),
  () => ({ usePathname: () => '/my/videos/saved' }) as unknown as typeof import('next/navigation'),
)

describe('RssBookmarkTypeFilter', () => {
  beforeAll(() => mergeMessages('es', esMessages))

  it('names the kinds of saved items in Spanish', () => {
    render(
      <UiLocaleProvider uiLocale='es'>
        <RssBookmarkTypeFilter listType='saved' />
      </UiLocaleProvider>,
    )

    expect(screen.getByRole('link', { name: 'Noticias' })).toHaveAttribute(
      'href',
      '/my/news-items/saved',
    )
    expect(screen.getByRole('link', { name: 'Videos' })).toHaveAttribute('href', '/my/videos/saved')
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Videos')
  })
})
