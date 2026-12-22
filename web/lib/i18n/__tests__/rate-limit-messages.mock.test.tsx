import { act, fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { ApiError } from '@vouchington/api-client'
import { SaveButton } from '@/components/shared/save-button'
import { bookmarkEntity } from '@/lib/api/client/bookmarks'
import onError from '@/lib/on-error'
import { RateLimitMessages } from '../rate-limit-messages'
import { UiLocaleProvider } from '../ui-locale-provider'
import { mergeMessages } from '../use-translations'

vi.mock(import('@/lib/api/client/bookmarks'), () => ({
  bookmarkEntity: vi.fn<VitestLooseMock>(),
  unbookmarkEntity: vi.fn<VitestLooseMock>(),
}))

describe('rate limit messages in Spanish', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mergeMessages('es', esMessages)
    render(
      <UiLocaleProvider uiLocale='es'>
        <RateLimitMessages />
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
