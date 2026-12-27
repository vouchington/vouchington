import { EventEmitter } from 'node:events'
import type { UiErrorMonitorOptions } from '@vouchington/playwright'
import { describe, expect, it, vi } from 'vitest'
import {
  withMonitoredPageFixture,
  type Browser,
  type BrowserContext,
  type TestInfo,
} from '../test.mts'

type Binding = (source: unknown, record: unknown) => void

function createFakeContext() {
  const events = new EventEmitter()
  let binding: Binding | undefined
  const context = Object.assign(events, {
    addInitScript: () => Promise.resolve(),
    exposeBinding: (_name: string, handler: Binding) => {
      binding = handler
      return Promise.resolve()
    },
    pages: () => [],
    route: () => Promise.resolve(),
    unroute: () => Promise.resolve(),
  })
  return {
    context: context as unknown as BrowserContext,
    respond(status: number, url: string) {
      events.emit('response', {
        request: () => ({ resourceType: () => 'fetch' }),
        status: () => status,
        url: () => url,
      })
    },
    record(kind: string, text: string) {
      binding?.({}, { kind, text, url: 'http://localhost:3000/x' })
    },
  }
}

async function showErrorsInSecondaryContext(
  options: Omit<UiErrorMonitorOptions, 'errorPageSelector'>,
  rejection?: { error: Error; attach: TestInfo['attach'] },
) {
  const fake = createFakeContext()
  const browser = {
    newPage: () => Promise.resolve({ context: () => fake.context, close: () => Promise.resolve() }),
  } as unknown as Browser

  await withMonitoredPageFixture(
    {
      browser,
      allowErrorPage: options.allowErrorPage,
      allowErrorToasts: options.allowErrorToasts,
      expectedServerErrors: [...(options.expectedServerErrors ?? [])],
    },
    async withMonitoredPage => {
      await withMonitoredPage(() => {
        fake.record('error-page', 'Something went wrong')
        fake.record('error-toast', 'Could not save')
        fake.respond(503, 'http://localhost:2900/api/expected')
        if (rejection) throw rejection.error
        return Promise.resolve()
      })
    },
    { attach: rejection?.attach } as TestInfo,
  )
}

describe('withMonitoredPage', () => {
  it('reports app errors from the secondary context', async () => {
    await expect(showErrorsInSecondaryContext({})).rejects.toThrow(
      /503 fetch[\s\S]+Something went wrong[\s\S]+Could not save/,
    )
  })

  it('attaches secondary app errors and preserves the callback failure', async () => {
    const error = new Error('Assertion timed out')
    const attach = vi.fn<TestInfo['attach']>().mockResolvedValue(undefined)
    await expect(showErrorsInSecondaryContext({}, { error, attach })).rejects.toBe(error)
    expect(attach).toHaveBeenCalledWith('Secondary page app errors', {
      body: expect.stringMatching(/503 fetch[\s\S]+Something went wrong[\s\S]+Could not save/),
      contentType: 'text/plain',
    })
  })

  it('preserves the callback failure if attaching the errors fails', async () => {
    const error = new Error('Assertion timed out')
    const attach = vi.fn<TestInfo['attach']>().mockRejectedValue(new Error('Attachment failed'))
    await expect(showErrorsInSecondaryContext({}, { error, attach })).rejects.toBe(error)
  })

  it('honors the fixture allowances in the secondary context', async () => {
    await expect(
      showErrorsInSecondaryContext({
        allowErrorPage: 'Deliberate error page',
        allowErrorToasts: 'Deliberate error toast',
        expectedServerErrors: [{ pattern: /\/api\/expected$/, reason: 'Deliberate HTTP failure' }],
      }),
    ).resolves.toBeUndefined()
  })
})
