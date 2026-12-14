import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  dialogImportReads,
  mockPathname,
  navbarUnderTest,
  setNavbarUser,
  testUser,
} from '@/test-helpers/components/navbar.mock-support'

import { flushPendingDynamicImports } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { act, fireEvent, render, screen } from '@testing-library/react'

import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'

import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'

import { Navbar as NavbarComponent } from '../navbar'

vi.mock(import('@/components/keyboard-shortcuts-dialog'), () => ({
  KeyboardShortcutsDialog: () => <div data-pw='keyboard-shortcuts-dialog' />,
}))

describe('Navbar sidebar trigger visibility', () => {
  beforeEach(() => {
    setNavbarUser(null)
    mockPathname.mockReturnValue('/')
  })

  it('keeps the sidebar trigger reachable by keyboard and assistive tech', () => {
    const { container } = render(navbarUnderTest(NavbarComponent))
    const trigger = container.querySelector('[data-pw="sidebar-trigger"]')
    // The trigger stays in the accessibility tree and keyboard order at every viewport.
    expect(trigger?.getAttribute('tabindex')).toBeNull()
    expect(trigger?.getAttribute('aria-hidden')).toBeNull()
  })
})

const searchButtonName = /Search\.\.\. (?:⌘|Ctrl) K, Open search/
const spanishSearchButtonName = /Buscar\.\.\. (?:⌘|Ctrl) K, Abrir búsqueda/

describe('Navbar dialog preloading', () => {
  beforeEach(() => {
    setNavbarUser(null)
    mockPathname.mockReturnValue('/')
    dialogImportReads.commandSearch.mockClear()
    dialogImportReads.writeDialog.mockClear()
  })

  it('preloads the dialog chunks once the browser is idle, without mounting the dialogs', async () => {
    setNavbarUser(testUser)
    const idleCallbacks: Array<() => void> = []
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idleCallbacks.push(callback))
    vi.stubGlobal('cancelIdleCallback', vi.fn<VitestLooseMock>())
    try {
      render(navbarUnderTest(NavbarComponent))
      expect(dialogImportReads.commandSearch).not.toHaveBeenCalled()
      expect(dialogImportReads.writeDialog).not.toHaveBeenCalled()

      await act(async () => {
        for (const callback of idleCallbacks) callback()
        await flushPendingDynamicImports()
      })

      expect(dialogImportReads.commandSearch).toHaveBeenCalled()
      expect(dialogImportReads.writeDialog).toHaveBeenCalled()
      expect(screen.queryByTestId('command-search')).toBeNull()
      expect(screen.queryByTestId('write-dialog')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('falls back to a timer when requestIdleCallback is unavailable', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestIdleCallback', undefined)
    try {
      render(navbarUnderTest(NavbarComponent))
      expect(dialogImportReads.commandSearch).not.toHaveBeenCalled()
      await act(async () => {
        await vi.runOnlyPendingTimersAsync()
      })
      expect(dialogImportReads.commandSearch).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })

  it('preloads search on hover, focus and pointer down of its trigger', async () => {
    vi.stubGlobal('requestIdleCallback', () => 0)
    vi.stubGlobal('cancelIdleCallback', vi.fn<VitestLooseMock>())
    try {
      render(navbarUnderTest(NavbarComponent))
      const searchButton = screen.getByRole('button', { name: searchButtonName })
      for (const fire of [
        () => fireEvent.pointerEnter(searchButton),
        () => fireEvent.focus(searchButton),
        () => fireEvent.pointerDown(searchButton),
      ]) {
        dialogImportReads.commandSearch.mockClear()
        await act(async () => {
          fire()
          await flushPendingDynamicImports()
        })
        expect(dialogImportReads.commandSearch).toHaveBeenCalled()
      }
      expect(screen.queryByTestId('command-search')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('preloads the write dialog on hover of the write button', async () => {
    setNavbarUser(testUser)
    vi.stubGlobal('requestIdleCallback', () => 0)
    vi.stubGlobal('cancelIdleCallback', vi.fn<VitestLooseMock>())
    try {
      render(navbarUnderTest(NavbarComponent))
      expect(dialogImportReads.writeDialog).not.toHaveBeenCalled()
      await act(async () => {
        fireEvent.pointerEnter(screen.getByRole('button', { name: 'Write' }))
        await flushPendingDynamicImports()
      })
      expect(dialogImportReads.writeDialog).toHaveBeenCalled()
      expect(screen.queryByTestId('write-dialog')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('Navbar layout', () => {
  beforeEach(() => {
    setNavbarUser(null)
    mockPathname.mockReturnValue('/')
  })

  it('keeps the search label visible at mobile and desktop breakpoints', () => {
    render(navbarUnderTest(NavbarComponent))

    const searchButton = screen.getByRole('button', { name: searchButtonName })
    expect(searchButton.textContent).toContain('Search...')

    const searchLabel = screen.getByText('Search...')
    expect(searchLabel).toBeVisible()
  })

  it('opens shortcuts on demand and keeps signed-in controls off the public navbar', async () => {
    render(navbarUnderTest(NavbarComponent))
    await act(flushPendingDynamicImports)
    expect(screen.queryByTestId('keyboard-shortcuts-dialog')).toBeNull()
    expect(screen.queryByTestId('write-dialog')).toBeNull()
    expect(screen.queryByTestId('inbox-button')).toBeNull()
    fireEvent.keyDown(window, { key: '?' })
    expect(await screen.findByTestId('keyboard-shortcuts-dialog')).toBeInTheDocument()
  })

  it('opens search from the keyboard without a prior button click', async () => {
    render(navbarUnderTest(NavbarComponent))
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(await screen.findByTestId('command-search')).toHaveAttribute('data-open', 'true')
  })

  it('opens search from the topbar search control', async () => {
    render(navbarUnderTest(NavbarComponent))

    await act(flushPendingDynamicImports)
    expect(screen.queryByTestId('command-search')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: searchButtonName }))

    expect(await screen.findByTestId('command-search')).toHaveAttribute('data-open', 'true')
  })

  it('renders topbar chrome from the resolved non-English UI locale catalog', () => {
    setNavbarUser(testUser)
    mergeMessages('es', esMessages)

    render(<UiLocaleProvider uiLocale='es'>{navbarUnderTest(NavbarComponent)}</UiLocaleProvider>)

    expect(screen.getByRole('button', { name: spanishSearchButtonName })).toBeInTheDocument()
    expect(screen.getByText('Buscar...')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Escribir' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open search' })).toBeNull()
    expect(screen.queryByText('Search...')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Write' })).toBeNull()
  })
})
