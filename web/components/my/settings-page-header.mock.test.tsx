import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SettingsPageHeader } from './settings-page-header'

let mockPathname = '/my/preferences'

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  usePathname: () => mockPathname,
}))

describe('SettingsPageHeader', () => {
  it('renders the title and description above the settings tabs', () => {
    mockPathname = '/my/preferences'
    render(
      <SettingsPageHeader
        title='Display'
        description='Customize your browsing experience'
      />,
    )

    const title = screen.getByRole('heading', { level: 1, name: 'Display' })
    const trail = screen.getByRole('navigation', { name: 'breadcrumb' })
    const tabs = screen.getAllByRole('navigation').find(nav => nav !== trail)!
    expect(trail.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(title.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Customize your browsing experience')).toBeInTheDocument()
  })

  it('renders no tabs outside the settings routes', () => {
    mockPathname = '/my/lists'
    render(<SettingsPageHeader title='Lists' />)

    expect(screen.getByRole('heading', { level: 1, name: 'Lists' })).toBeInTheDocument()
    expect(screen.getByRole('navigation')).toHaveAccessibleName('breadcrumb')
  })
})
