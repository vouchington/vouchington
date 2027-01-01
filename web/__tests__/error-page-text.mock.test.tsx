import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import ErrorPage from '../app/error'
import GlobalError from '../app/global-error'

// What every page gets when the API has no text to give: each label is blank.
vi.mock(import('@/lib/i18n/use-translations'), async importOriginal => ({
  ...(await importOriginal()),
  useTranslations: () => () => '',
}))

describe('root error pages when the API has no text', () => {
  it.each([
    ['route', ErrorPage],
    ['global', GlobalError],
  ])('still shows the %s error page’s text', (_name, Page) => {
    render(
      <Page
        error={new Error('unexpected')}
        reset={vi.fn<() => void>()}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
