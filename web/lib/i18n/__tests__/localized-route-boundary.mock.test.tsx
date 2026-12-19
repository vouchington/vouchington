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
// Real route selectors: `/` and `/news` differ; `/a` and `/my/settings` share the chrome-only key.
const HOME = '/'

function RouteCopy({ id }: { id: string }) {
  const t = useTranslations()
  return <p data-testid='route-copy'>{t(id)}</p>
}

function App({
  catalogPathname = '/',
  initialCatalog = INITIAL_CATALOG,
  initialLocale = 'en',
  locale = 'fr',
  id,
}: {
  catalogPathname?: string
  initialCatalog?: EnCatalog
  initialLocale?: string
  locale?: string
  id: string
}) {
  return (
    <UiLocaleProvider uiLocale={locale}>
      <LocalizedRouteBoundary
        catalogPathname={catalogPathname}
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
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  it('renders the initial server catalog without calling the browser route loader', () => {
    nav.setPathname(HOME)
    render(
      <App
        locale='en'
        id='nav.home'
      />,
    )

    expect(screen.getByTestId('route-copy')).toHaveTextContent('Home')
    expect(getRouteMessagesPromise).not.toHaveBeenCalled()
  })

  it('never calls the browser loader during server rendering', () => {
    nav.setPathname('/news')
    getRouteMessagesPromise.mockImplementation(() => {
      throw new Error('the route loader must not run while the server renders')
    })
    vi.stubGlobal('window', undefined)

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

    nav.setPathname(HOME)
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
    // Returning to the catalog's own route reuses the initial catalog without another load.
    getRouteMessagesPromise.mockClear()
    nav.setPathname(HOME)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'back' }))
    })
    expect(screen.getByTestId('route-copy')).toHaveTextContent('Home')
    expect(getRouteMessagesPromise).not.toHaveBeenCalled()
  })

  describe('when the root layout re-sends its catalog', () => {
    const CATALOG_A: EnCatalog = { extracted: { a: { copy_1: 'Copy A' } } }
    const CATALOG_B: EnCatalog = { extracted: { b: { copy_1: 'Copy B' } } }
    const PATH_A = '/news'
    const PATH_B = '/communities'

    function RefreshHarness() {
      const [id, setId] = useState('extracted.a.copy_1')
      const [served, setServed] = useState({ catalog: CATALOG_A, pathname: PATH_A })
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
            onClick={() => startTransition(() => setId('extracted.a.copy_1'))}
          >
            to-a
          </button>
          <button
            type='button'
            onClick={() =>
              startTransition(() => setServed({ catalog: CATALOG_B, pathname: PATH_B }))
            }
          >
            refresh-b
          </button>
          <button
            type='button'
            onClick={() =>
              startTransition(() => setServed({ catalog: CATALOG_A, pathname: PATH_A }))
            }
          >
            refresh-a
          </button>
          <App
            catalogPathname={served.pathname}
            id={id}
            initialCatalog={served.catalog}
            initialLocale='fr'
            locale='fr'
          />
        </>
      )
    }

    function mockRoutes() {
      getRouteMessagesPromise.mockImplementation((locale: string, pathname: string) => {
        if (pathname === PATH_A) return Promise.resolve(CATALOG_A)
        if (pathname === PATH_B) return Promise.resolve(CATALOG_B)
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

    async function renderAtA() {
      mockRoutes()
      nav.setPathname(PATH_A)
      await act(async () => {
        render(<RefreshHarness />)
      })
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy A')
    }

    it('loads the first route again after a refresh delivered the catalog of another route', async () => {
      await renderAtA()
      await click('to-b', PATH_B)
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy B')
      // router.refresh() at /communities: the layout re-renders with that route's catalog.
      await click('refresh-b')
      getRouteMessagesPromise.mockClear()

      await click('to-a', PATH_A)
      expect(getRouteMessagesPromise).toHaveBeenCalledWith('fr', PATH_A)
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy A')
    })

    it('loads the destination when a refresh for the old route lands after navigating', async () => {
      await renderAtA()
      // The client is already at /communities, but the refresh response still covers /news.
      nav.setPathname(PATH_B)
      await click('refresh-a')
      await click('to-b')
      await act(async () => {
        await Promise.resolve()
      })

      expect(getRouteMessagesPromise).toHaveBeenCalledWith('fr', PATH_B)
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy B')
    })

    it('skips the loader when the destination shares the catalog key', async () => {
      mockRoutes()
      nav.setPathname('/a')
      await act(async () => {
        render(
          <App
            catalogPathname='/my/settings'
            id='extracted.a.copy_1'
            initialCatalog={CATALOG_A}
            initialLocale='fr'
            locale='fr'
          />,
        )
      })

      expect(getRouteMessagesPromise).not.toHaveBeenCalled()
      expect(screen.getByTestId('route-copy')).toHaveTextContent('Copy A')
    })
  })
})
