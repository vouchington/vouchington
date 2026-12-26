import { setTimeout as delay } from 'node:timers/promises'
import type { ConsoleMessage, Page, Request, Response } from '@playwright/test'

const SNAPSHOT_TIMEOUT_MS = 1000

// The next route in the batch reuses this page. Observe only this navigation and leave
// request accounting to the sweep's existing listeners.
export function observeNavigation(page: Page) {
  const pending = new Set<Request>()
  const failures: string[] = []
  const messages: string[] = []
  const resource = (request: Request) =>
    `${request.resourceType()} ${new URL(request.url()).pathname}`
  const started = (request: Request) => {
    pending.add(request)
  }
  const finished = (request: Request) => {
    pending.delete(request)
  }
  const failed = (request: Request) => {
    finished(request)
    failures.push(`${resource(request)} ${request.failure()?.errorText}`)
  }
  const received = (response: Response) => {
    if (response.status() >= 400)
      failures.push(`${resource(response.request())} ${response.status()}`)
  }
  const onError = (error: Error) => messages.push(error.message)
  const onConsole = (message: ConsoleMessage) => {
    if (message.type() === 'error' || message.type() === 'warning') messages.push(message.text())
  }
  page.on('request', started)
  page.on('requestfinished', finished)
  page.on('requestfailed', failed)
  page.on('response', received)
  page.on('pageerror', onError)
  page.on('console', onConsole)

  return {
    async snapshot() {
      const url = page.url().split(/[?#]/)[0]
      const resources = [...pending].map(resource)
      // Bound the entire read from Node, even when the browser's main thread is stuck.
      const state = await Promise.race([
        page
          .evaluate(() => ({
            readyState: document.readyState,
            hydrated: document.documentElement.getAttribute('data-hydrated'),
          }))
          .catch(() => 'document unavailable'),
        delay(SNAPSHOT_TIMEOUT_MS, 'document unavailable', { ref: false }),
      ])
      return { url, state, pending: resources, failures, messages }
    },
    stop() {
      page.off('request', started)
      page.off('requestfinished', finished)
      page.off('requestfailed', failed)
      page.off('response', received)
      page.off('pageerror', onError)
      page.off('console', onConsole)
    },
  }
}
