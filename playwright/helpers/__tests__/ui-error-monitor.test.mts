import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import {
  withMonitoredPageFixture,
  type Browser,
  type BrowserContext,
  type TestInfo,
} from '../test.mts'
import { monitorUiErrors, type UiErrorMonitorOptions } from '../ui-error-monitor.mts'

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

async function failuresFor(
  options: UiErrorMonitorOptions,
  act: (fake: ReturnType<typeof createFakeContext>) => void,
) {
  const fake = createFakeContext()
  const monitor = await monitorUiErrors(fake.context, options)
  act(fake)
  return monitor.failures()
}

describe('monitorUiErrors', () => {
  it('reports same-origin 5xx responses with status and resource type', async () => {
    const failures = await failuresFor({}, fake => {
      fake.respond(503, 'http://localhost:2900/api/things')
    })
    expect(failures).toStrictEqual([
      'Same-origin 5xx response: 503 fetch http://localhost:2900/api/things',
    ])
  })

  it('ignores 404s, external 5xx responses and expected server errors', async () => {
    const failures = await failuresFor(
      { expectedServerErrors: [{ pattern: /\/api\/flaky/, reason: 'asserts the 500 path' }] },
      fake => {
        fake.respond(404, 'http://localhost:3000/missing')
        fake.respond(500, 'https://example.com/thing')
        fake.respond(500, 'http://localhost:2900/api/flaky')
      },
    )
    expect(failures).toStrictEqual([])
  })

  it('reports error toasts and error pages until a reasoned opt-out allows them', async () => {
    const record = (fake: ReturnType<typeof createFakeContext>) => {
      fake.record('error-toast', 'Could not save')
      fake.record('error-page', 'Something went wrong')
    }
    expect(await failuresFor({}, record)).toHaveLength(2)
    expect(await failuresFor({ allowErrorToasts: 'asserts failure toast' }, record)).toStrictEqual([
      'Error boundary page rendered at http://localhost:3000/x: Something went wrong',
    ])
    expect(
      await failuresFor(
        { allowErrorPage: 'renders the page', allowErrorToasts: 'asserts failure toast' },
        record,
      ),
    ).toStrictEqual([])
  })
})

async function showErrorsInSecondaryContext(
  options: UiErrorMonitorOptions,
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
      expectedServerErrors: options.expectedServerErrors ?? [],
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
      /Same-origin 5xx response[\s\S]+Error boundary page rendered[\s\S]+Error toast shown/,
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
