import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const { mockGetCurrentUser } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  usePathname: () => '/my/preferences',
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))

vi.mock(import('@/components/my/preferences-form'), () => ({
  PreferencesForm: () => <div data-pw='preferences-form' />,
}))

import PreferencesPage from './page'

describe('PreferencesPage', () => {
  it('renders the shared settings header above the preferences form', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1' })
    render(await PreferencesPage())

    expect(screen.getByText('Display')).toBeInTheDocument()
    expect(screen.getByText('Customize your browsing experience')).toBeInTheDocument()
    expect(document.querySelector('[data-pw="settings-page-header"]')).toBeInTheDocument()
    const title = screen.getByRole('heading', { level: 1, name: 'Display' })
    expect(
      title.compareDocumentPosition(screen.getByRole('navigation', { name: /settings/i })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(document.querySelector('[data-pw="preferences-form"]')).toBeInTheDocument()
  })
})
