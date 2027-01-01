import { Fragment, Suspense, act, startTransition, useCallback, useEffect, useState } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { StaleMetadataCleanup } from '../stale-metadata-cleanup'

let root: Root | undefined

/** Runs once the shell has hydrated and before the Suspense boundary has. */
function NavigateOnMount({ onMount }: { onMount: () => void }) {
  useEffect(onMount, [onMount])
  return null
}

/** The shape Next.js renders metadata in: a hidden div, a Suspense boundary, then the tags. */
function App({ navigateOnMount = false }: { navigateOnMount?: boolean }) {
  const [page, setPage] = useState('a')
  const navigate = useCallback((next: string) => startTransition(() => setPage(next)), [])
  const navigateToB = useCallback(() => navigate('b'), [navigate])
  return (
    <html lang='en'>
      <body>
        <StaleMetadataCleanup />
        {navigateOnMount && <NavigateOnMount onMount={navigateToB} />}
        {['a', 'b', 'c'].map(next => (
          <button
            key={next}
            type='button'
            value={next}
            onClick={() => navigate(next)}
          >
            {next}
          </button>
        ))}
        {/* A boundary that survives navigation, as a layout's does. */}
        <div hidden>
          <Suspense>
            {page !== 'c' && (
              <meta
                name='robots'
                content='index'
              />
            )}
          </Suspense>
        </div>
        <Fragment key={page}>
          <div hidden>
            <Suspense>
              <title>{`title ${page}`}</title>
              <meta
                name='description'
                content={`description ${page}`}
              />
              {page === 'a' && (
                <link
                  rel='canonical'
                  href='https://example.test/a'
                />
              )}
            </Suspense>
          </div>
        </Fragment>
      </body>
    </html>
  )
}

const errors: unknown[] = []

async function loadPage(navigateOnMount = false, unclaimed = '') {
  const server = new DOMParser().parseFromString(renderToString(<App />), 'text/html')
  document.documentElement.lang = server.documentElement.lang
  document.head.innerHTML = server.head.innerHTML + unclaimed
  document.body.innerHTML = server.body.innerHTML
  await act(async () => {
    root = hydrateRoot(document, <App navigateOnMount={navigateOnMount} />, {
      onRecoverableError: error => errors.push(error),
      onUncaughtError: error => errors.push(error),
    })
  })
}

function sorted(values: string[]) {
  return values.toSorted((a, b) => a.localeCompare(b))
}

function tags() {
  return sorted(
    Array.from(
      document.querySelectorAll(
        'title, meta[name="description"], meta[name="robots"], link[rel="canonical"]',
      ),
      tag => String(tag.textContent || tag.getAttribute('content') || tag.getAttribute('href')),
    ),
  )
}

async function clickToNavigate(page: string) {
  await act(async () =>
    document.querySelector<HTMLButtonElement>(`button[value="${page}"]`)?.click(),
  )
}

const pageA = sorted(['index', 'title a', 'description a', 'https://example.test/a'])
const pageB = sorted(['index', 'title b', 'description b'])

describe('StaleMetadataCleanup', () => {
  afterEach(async () => {
    await act(async () => root?.unmount())
    const seen = errors.splice(0)
    if (seen.length > 0) throw new AggregateError(seen, `React reported ${seen.join('; ')}`)
  })

  it('removes the server tags when a navigation comes before they hydrate', async () => {
    await loadPage(true)
    // The surviving boundary lost its server tag too, and rendered a new one when it hydrated.
    expect(tags()).toEqual(pageB)
  })

  it('leaves the removal of hydrated tags to React', async () => {
    await loadPage()
    expect(tags()).toEqual(pageA)
    await clickToNavigate('b')
    expect(tags()).toEqual(pageB)
    // React removes a hydrated tag it kept across a navigation, and throws if someone else did.
    await clickToNavigate('c')
    expect(tags()).toEqual(sorted(['description c', 'title c']))
    await clickToNavigate('a')
    expect(tags()).toEqual(pageA)
  })

  it('removes nothing for a title React does not own', async () => {
    await loadPage(false, '<meta name="description" content="unclaimed">')
    const title = document.createElement('title')
    title.textContent = 'from a script'
    await act(async () => document.head.append(title))
    expect(tags()).toContain('unclaimed')
  })
})
