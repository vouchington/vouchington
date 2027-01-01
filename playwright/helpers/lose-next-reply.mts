import type { Page } from './test.mts'

/** Lets the next matching write reach the server, then answers the page with a timeout. */
export async function loseNextReply(
  page: Page,
  method: 'POST' | 'PATCH' | 'DELETE' | 'PUT',
  url: string,
): Promise<void> {
  await page.route(
    url,
    async route => {
      const request = route.request()
      if (request.method() !== method) throw new Error(`Unexpected ${request.method()} request`)
      const response = await route.fetch({
        headers: {
          ...request.headers(),
          origin: new URL(request.url()).origin,
          'sec-fetch-dest': 'empty',
          'sec-fetch-mode': 'cors',
          'sec-fetch-site': 'same-origin',
        },
      })
      if (!response.ok()) throw new Error(`The server refused the ${method}: ${response.status()}`)
      await route.fulfill({ status: 504, json: { code: 'GATEWAY_TIMEOUT' } })
    },
    { times: 1 },
  )
}
