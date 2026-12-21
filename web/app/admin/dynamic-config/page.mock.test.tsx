import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DynamicConfigPage from './page'

const stateMocks = vi.hoisted(() => ({
  loadData: vi.fn<VitestLooseMock>(),
  selectNamespace: vi.fn<VitestLooseMock>(),
  updateField: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('./dynamic-config-state'), () => ({
  useDynamicConfigState: () => ({
    activeNamespace: 'feature-flags',
    details: null,
    history: [],
    loadData: stateMocks.loadData,
    loading: false,
    loadedAt: null,
    namespaces: [
      {
        namespace: 'feature-flags',
        label: 'Feature Flags',
        description: 'Runtime feature toggles',
        field_count: 1,
        can_view: true,
        can_update: true,
      },
      {
        namespace: 'recaptcha-config',
        label: 'reCAPTCHA',
        description: 'Runtime reCAPTCHA controls',
        field_count: 2,
        can_view: true,
        can_update: true,
      },
    ],
    savingFields: {},
    selectNamespace: stateMocks.selectNamespace,
    updateField: stateMocks.updateField,
  }),
}))

vi.mock(import('./namespace-panel'), () => ({
  DynamicConfigNamespacePanel: () => <div data-pw='dynamic-config-namespace-panel' />,
}))

describe('DynamicConfigPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders and filters dynamic config namespaces', () => {
    render(<DynamicConfigPage />)

    const heading = screen.getByRole('heading', { name: 'Dynamic Config' })
    expect(heading).toBeInTheDocument()
    expect(heading).toHaveAttribute('data-pw', 'dynamic-config-heading')
    expect(screen.getByText('Feature Flags')).toBeInTheDocument()
    expect(screen.getByText('reCAPTCHA')).toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox', { name: 'Search namespaces' }), {
      target: { value: 'captcha' },
    })

    expect(screen.queryByText('Feature Flags')).toBeNull()
    expect(screen.getByText('reCAPTCHA')).toBeInTheDocument()
  })

  it('refreshes and selects namespaces', () => {
    render(<DynamicConfigPage />)

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    fireEvent.click(screen.getByRole('button', { name: /reCAPTCHA/ }))

    expect(stateMocks.loadData).toHaveBeenCalled()
    expect(stateMocks.selectNamespace).toHaveBeenCalledWith('recaptcha-config')
  })

  it('constrains the mobile layout grid and namespace list to prevent 390px horizontal overflow', () => {
    const { container } = render(<DynamicConfigPage />)

    const aside = container.querySelector('aside')
    expect(aside).not.toBeNull()
    expect(aside).toHaveClass('min-w-0')

    const layoutGrid = aside?.parentElement
    expect(layoutGrid).toHaveClass('grid', 'grid-cols-1', 'lg:grid-cols-[280px_minmax(0,1fr)]')

    const namespaceButtons = container.querySelectorAll(
      '[data-pw="dynamic-config-namespace-button"]',
    )
    expect(namespaceButtons.length).toBeGreaterThan(0)
    for (const button of namespaceButtons) {
      expect(button).toHaveClass('min-w-0', 'flex-col', 'items-start', 'whitespace-normal')
      const spans = button.querySelectorAll('span')
      expect(spans).toHaveLength(2)
      for (const span of spans) {
        expect(span).toHaveClass('w-full', 'truncate')
      }
    }
  })
})
