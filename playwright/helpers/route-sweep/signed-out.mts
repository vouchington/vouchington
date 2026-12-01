import type { ConsoleMessage, Page, Request, Response } from '@playwright/test'

interface SignedOutHygieneCapture {
  myApiRequests: string[]
  unauthorizedResponses: string[]
  unauthorizedConsoleErrors: string[]
  dispose: () => void
}

export function captureSignedOutNetworkAndConsole(page: Page): SignedOutHygieneCapture {
  const myApiRequests: string[] = []
  const unauthorizedResponses: string[] = []
  const unauthorizedConsoleErrors: string[] = []

  const onRequest = (request: Request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/v1/my/')) {
      myApiRequests.push(`${request.method()} ${pathname}`)
    }
  }
  const onResponse = (response: Response) => {
    if (response.status() === 401) {
      unauthorizedResponses.push(`${response.status()} ${new URL(response.url()).pathname}`)
    }
  }
  const onConsole = (message: ConsoleMessage) => {
    if (message.type() === 'error' && /\b401\b|unauthorized/i.test(message.text())) {
      unauthorizedConsoleErrors.push(message.text())
    }
  }

  page.on('request', onRequest)
  page.on('response', onResponse)
  page.on('console', onConsole)

  return {
    myApiRequests,
    unauthorizedResponses,
    unauthorizedConsoleErrors,
    dispose: () => {
      page.off('request', onRequest)
      page.off('response', onResponse)
      page.off('console', onConsole)
    },
  }
}
