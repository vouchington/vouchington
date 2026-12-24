import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { createTranslator } from '@ts-shared/ui-messages'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderAuthGatedStreaming } from '../render-auth-gated-streaming'

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: () => Promise.resolve(createTranslator('es', esMessages)),
}))

function FailingSection(): never {
  throw new Error('section failed')
}

describe('renderAuthGatedStreaming', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockReturnValue(undefined)
  })

  it('says that the section did not load, whatever the section holds', async () => {
    const section = await renderAuthGatedStreaming({
      isAuthenticated: true,
      dataPromise: Promise.resolve(null),
      renderLoggedOut: () => null,
      renderStreaming: <FailingSection />,
    })
    await act(async () => render(section))

    expect(screen.getByText('No se pudo cargar esta sección.')).toBeInTheDocument()
  })
})
