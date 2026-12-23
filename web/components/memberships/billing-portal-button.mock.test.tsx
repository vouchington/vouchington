import { ApiError } from '@vouchington/api-client'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const { mockCreateBillingPortalSession, mockLocationAssign } = vi.hoisted(() => ({
  mockCreateBillingPortalSession: vi.fn<VitestLooseMock>(),
  mockLocationAssign: vi.fn<VitestLooseMock>(),
}))
const originalWindowLocationDescriptor = Object.getOwnPropertyDescriptor(window, 'location')

vi.mock(import('@/lib/api/client'), () => ({
  createBillingPortalSession: mockCreateBillingPortalSession,
}))

import { BillingPortalButton } from './billing-portal-button'

async function clickButton() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button'))
  })
}

describe('BillingPortalButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setLocationAssign(mockLocationAssign)
  })

  afterEach(() => restoreLocationAssign())

  it('redirects to the billing portal URL', async () => {
    mockCreateBillingPortalSession.mockResolvedValue({
      portal_session: { url: 'https://billing.stripe.com/session/test_123' },
    })
    render(<BillingPortalButton returnPath='/plans' />)
    await clickButton()
    await waitFor(() => {
      expect(mockLocationAssign).toHaveBeenCalledWith('https://billing.stripe.com/session/test_123')
    })
    expect(screen.queryByText(/failed to open/i)).toBeNull()
  })

  it('shows the Spanish fallback inline when the billing service fails', async () => {
    mergeMessages('es', esMessages)
    mockCreateBillingPortalSession.mockRejectedValueOnce(new ApiError('Internal Server Error', 500))
    render(
      <UiLocaleProvider uiLocale='es'>
        <BillingPortalButton returnPath='/plans' />
      </UiLocaleProvider>,
    )
    expect(screen.getByRole('button')).toHaveTextContent('Administrar facturación')
    await clickButton()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Algo ha salido mal. Inténtalo de nuevo.',
    )
    expect(mockLocationAssign).not.toHaveBeenCalled()
  })

  it('shows an error when the billing portal URL is missing', async () => {
    mockCreateBillingPortalSession.mockResolvedValue({
      portal_session: { url: null },
    })
    render(<BillingPortalButton returnPath='/plans' />)
    await clickButton()
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/failed to open/i)
    })
    expect(mockLocationAssign).not.toHaveBeenCalled()
  })

  it('blocks redirect and shows an error for non-https URLs', async () => {
    mockCreateBillingPortalSession.mockResolvedValue({
      portal_session: { url: 'http://billing.stripe.com/session/test_123' },
    })
    render(<BillingPortalButton returnPath='/plans' />)
    await clickButton()
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/not secure/i)
    })
    expect(mockLocationAssign).not.toHaveBeenCalled()
  })
})

function setLocationAssign(implementation: typeof window.location.assign) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { assign: implementation },
  })
}

function restoreLocationAssign() {
  if (originalWindowLocationDescriptor) {
    Object.defineProperty(window, 'location', originalWindowLocationDescriptor)
  }
}
