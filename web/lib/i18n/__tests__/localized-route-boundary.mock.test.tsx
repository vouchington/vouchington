import { startTransition, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import type { EnCatalog } from '@ts-shared/ui-messages'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from 'vouchington-tooling/next-navigation-mock'
import { LocalizedRouteBoundary } from '../localized-route-boundary'
import { useTranslations } from '../use-translations'
import { UiLocaleProvider } from '../ui-locale-provider'

const { getRouteMessagesPromise, seedRouteMessages } = vi.hoisted(() => ({
  getRouteMessagesPromise: vi.fn<VitestLooseMock>(),
  seedRouteMessages: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/i18n/route-messages-cache'), () => ({
  getRouteMessagesPromise,
  seedRouteMessages,
}))
vi.mock<typeof import('next/navigation')>(import('next/navigation'), () => navMockModule)

const nav = createNavMock()
const INITIAL_CATALOG: EnCatalog = { nav: { home: 'Home' } }

function RouteCopy({ id }: { id: string }) {
  const t = useTranslations()
  return <p data-testid='route-copy'>{t(id)}</p>
}

function App({
  initialCatalog = INITIAL_CATALOG,
  initialLocale = 'en',
  locale = 'fr',
  id,
}: {
  initialCatalog?: EnCatalog
  initialLocale?: string
  locale?: string
  id: string
}) {
  return (
    <UiLocaleProvider uiLocale={locale}>
      <LocalizedRouteBoundary
        initialCatalog={initialCatalog}
        initialLocale={initialLocale}
      >
        <RouteCopy id={id} />
      </LocalizedRouteBoundary>
    </UiLocaleProvider>
  )
}

describe('LocalizedRouteBoundary', () => {
  beforeEach(() => {
    nav.reset()
    getRouteMessagesPromise.mockReset()
    seedRouteMessages.mockReset()
  })

  afterEach(() => {
    document.body.replaceChildren()
  })

  it('renders the initial server catalog without calling the browser route loader', () => {
    nav.setPathname('/')
    render(
      <App
        locale='en'
        id='nav.home'
      />,
    )

    expect(screen.getByTestId('route-copy')).toHaveTextContent('Home')
    expect(getRouteMessagesPromise).not.toHaveBeenCalled()
  })

  it('keeps SSR outside Suspense when usePathname differs from the request header', () => {
    nav.setPathname('/source/01a09ae2-5a74-7520-a5ab-355d6f7e83a7')
    getRouteMessagesPromise.mockImplementation(() => {
      throw new Error('the route loader must not run while the server renders')
    })

    const html = renderToString(
      <App
        locale='en'
        id='nav.home'
      />,
    )

    expect(html).toBe('<p data-testid="route-copy">Home</p>')
    expect(getRouteMessagesPromise).not.toHaveBeenCalled()
  })

  it('keeps the previous route mounted until the destination catalog is merged', async () => {
    let resolveDestination!: (catalog: EnCatalog) => void
    const destination = new Promise<EnCatalog>(resolve => {
      resolveDestination = resolve
    })
    getRouteMessagesPromise.mockImplementation((locale: string, pathname: string) => {
      if (locale === 'fr' && pathname === '/my/notifications') return destination
      throw new Error(`unexpected route load for ${locale} ${pathname}`)
    })

    function Harness() {
      const [id, setId] = useState('nav.home')
      return (
        <>
          <button
            type='button'
            onClick={() =>
              startTransition(() => setId('extracted.my.settingsRoutes.account_7e1b0d56'))
            }
          >
            go
          </button>
          <button
            type='button'
            onClick={() => startTransition(() => setId('nav.home'))}
          >
            back
          </button>
          <App
            id={id}
            initialLocale='fr'
            locale='fr'
          />
        </>
      )
    }

    nav.setPathname('/')
    await act(async () => {
      render(<Harness />)
    })
    const before = screen.getByTestId('route-copy')
    expect(before).toHaveTextContent('Home')
    expect(getRouteMessagesPromise).not.toHaveBeenCalled()

    nav.setPathname('/my/notifications')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'go' }))
      await Promise.resolve()
    })
    // The previous page stays on screen, untouched, while the destination catalog loads.
    expect(screen.getByTestId('route-copy')).toBe(before)
    expect(before).toHaveTextContent('Home')

    await act(async () => {
      resolveDestination({ extracted: { my: { settingsRoutes: { account_7e1b0d56: 'Account' } } } })
      await destination
    })

    expect(screen.getByTestId('route-copy')).toHaveTextContent('Account')
    expect(getRouteMessagesPromise).toHaveBeenCalledWith('fr', '/my/notifications')
    // Returning to the first route reuses the initial catalog without another load.
    getRouteMessagesPromise.mockClear()
    nav.setPathname('/')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'back' }))
    })
    expect(screen.getByTestId('route-copy')).toHaveTextContent('Home')
    expect(getRouteMessagesPromise).not.toHaveBeenCalled()
  })

  describe('when the root layout re-sends its catalog', () => {
    const CATALOG_A: EnCatalog = { extracted: { a: { copy_1: 'Copy A' } } }
    const CATALOG_B: EnCatalog = { extracted: { b: { copy_1: 'Copy B' } } }

    function RefreshHarness({ refreshCatalog }: { refreshCatalog: EnCatalog }) {
      const [id, setId] = useState('extracted.a.copy_1')
      const [catalog, setCatalog] = useState(CATALOG_A)
      return (
        <>
          <button
            type='button'
            onClick={() => startTransition(() => setId('extracted.b.copy_1'))}
          >
            to-b
          </button>
          <button
            type='button'
            onClick={() => setCatalog(refreshCatalog)}
          >
            refresh
          </button>
          <button
            type='button'
            onClick={() => startTransition(() => setId('extracted.a.copy_1'))}
          >
            to-a
          </button>
          <App
            id={id}
            initialCatalog={catalog}
            initialLocale='fr'
            locale='fr'
          />
        </>
      )
    }

    function mockRoutes() {
      getRouteMessagesPromise.mockImplementation((locale: string, pathname: string) => {
        if (pathname === '/a') return Promise.resolve(CATALOG_A)
        if (pathname === '/b') return Promise.resolve(CATALOG_B)
        throw new Error(`unexpected route load for ${locale} ${pathname}`)
      })
    }

    async function click(name: string, pathname?: string) {
      if (pathname) nav.setPathname(pathname)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }))
        await Promise.resolve()
      })
    }

    it('loads the first route again after a refresh re-based the catalog on another route', async () => {
      mockRoutes()
      nav.setPathname('/a')
      await act(async () => {
        render(<RefreshHarness refreshCatalog={CATALOG_B} />)
      })
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy A')

      await click('to-b', '/b')
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy B')
      // router.refresh() at /b: the layout re-renders with the catalog for /b.
      await click('refresh')
      getRouteMessagesPromise.mockClear()

      await click('to-a', '/a')
      expect(getRouteMessagesPromise).toHaveBeenCalledWith('fr', '/a')
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy A')
    })

    it('keeps the base when the catalog identity does not change across navigations', async () => {
      mockRoutes()
      nav.setPathname('/a')
      await act(async () => {
        render(<RefreshHarness refreshCatalog={CATALOG_A} />)
      })
      await click('to-b', '/b')
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy B')
      // Same identity: the base stays at /a, so returning to /a uses the initial catalog.
      await click('refresh')
      getRouteMessagesPromise.mockClear()
      await click('to-a', '/a')

      expect(getRouteMessagesPromise).not.toHaveBeenCalled()
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy A')
    })
  })
})
