import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast, Toaster } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { ApiError } from '@vouchington/api-client'
import { SaveButton } from '@/components/shared/save-button'
import { bookmarkEntity } from '@/lib/api/client/bookmarks'
import onError from '@/lib/on-error'
import { ErrorMessages } from '../error-messages'
import { UiLocaleProvider } from '../ui-locale-provider'
import { mergeMessages } from '../use-translations'

vi.mock(import('@/lib/api/client/bookmarks'), () => ({
  bookmarkEntity: vi.fn<VitestLooseMock>(),
  unbookmarkEntity: vi.fn<VitestLooseMock>(),
}))

const SIGNED_OUT =
  'Tu sesión está cerrada. Inicia sesión en otra pestaña y vuelve a intentarlo aquí.'

describe('error messages in Spanish', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mergeMessages('es', esMessages)
    render(
      <UiLocaleProvider uiLocale='es'>
        <ErrorMessages />
        <SaveButton
          entityType='post'
          entityId='post-1'
        />
      </UiLocaleProvider>,
    )
  })

  it.each([
    [{}, 'Demasiadas solicitudes. Vuelve a intentarlo más tarde.'],
    [{ retry_after: 1 }, 'Demasiadas solicitudes. Espera 1 segundo y vuelve a intentarlo.'],
    [{ retry_after: 30 }, 'Demasiadas solicitudes. Espera 30 segundos y vuelve a intentarlo.'],
    [
      { code: 'CONTRIBUTION_QUOTA_EXCEEDED', retry_after_seconds: 60 },
      'Server reason. Espera 60 segundos y vuelve a intentarlo.',
    ],
  ])('explains a refused request with %j', (data, message) => {
    const error = new ApiError('Server reason.', 429, data)

    expect(onError(error, { fallback: 'Fallback', display: 'inline' })).toBe(message)
  })

  it('tells a person whose session ended how to continue', async () => {
    render(<Toaster />)
    const error = new ApiError('Unauthorized', 401, { code: 'AUTH_REQUIRED' })

    act(() => {
      expect(onError(error, { fallback: 'Fallback' })).toBe(SIGNED_OUT)
    })

    // Sonner adds the message before it makes it visible.
    await waitFor(() => expect(screen.getByText(SIGNED_OUT)).toBeVisible())
    const signIn = screen.getByRole('link', { name: 'Iniciar sesión' })
    expect(signIn).toHaveAttribute('href', '/login')
    expect(signIn).toHaveAttribute('target', '_blank')
  })

  it('explains a bookmark refused because the session ended', async () => {
    const showError = vi.spyOn(toast, 'error')
    vi.mocked(bookmarkEntity).mockRejectedValue(
      new ApiError('Unauthorized', 401, { code: 'AUTH_REQUIRED' }),
    )

    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })

    expect(showError).toHaveBeenCalledExactlyOnceWith(SIGNED_OUT, expect.anything())
  })

  it('explains a refused bookmark', async () => {
    const showError = vi.spyOn(toast, 'error')
    vi.mocked(bookmarkEntity).mockRejectedValue(new ApiError('Slow down', 429, { retry_after: 5 }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })

    expect(showError).toHaveBeenCalledExactlyOnceWith(
      'Demasiadas solicitudes. Espera 5 segundos y vuelve a intentarlo.',
    )
  })
})
