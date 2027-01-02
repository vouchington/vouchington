import { describe, expect, it, vi } from 'vitest'
import http from 'node:http'
import { Socket } from 'node:net'
import { drainApiTraffic, registerProductionApiShutdownCallbacks } from './shutdown.mts'
import { logger } from '@ts-shared/utils/logger'

type AsyncCallback = () => Promise<void>

describe('api serve shutdown callbacks', () => {
  it('wires production shutdown callbacks through native server-close methods', async () => {
    const record = vi.fn<(event: string) => void>()
    const addShutdownCallback = vi.fn<(callback: AsyncCallback) => number>().mockReturnValue(1)
    let drainCallback: AsyncCallback | undefined
    const server = {
      close: (callback: (error?: Error) => void) => {
        record('close')
        callback()
      },
      closeIdleConnections: () => {
        record('closeIdleConnections')
      },
      closeAllConnections: () => {
        record('closeAllConnections')
      },
    } as unknown as Parameters<typeof registerProductionApiShutdownCallbacks>[0]

    registerProductionApiShutdownCallbacks(server, {
      addShutdownCallback,
      addDrainCallback: callback => {
        drainCallback = callback
        return 2
      },
      beginNativeShutdown: () => {
        record('begin-native-shutdown')
      },
      waitForNativeDrain: () => {
        record('wait-for-native-drain')
        return Promise.resolve()
      },
      log: () => {},
    })

    expect(addShutdownCallback).toHaveBeenCalledOnce()
    expect(drainCallback).toBeDefined()

    await addShutdownCallback.mock.calls[0]![0]()
    await drainCallback!()

    // `close`'s callback fires synchronously above (simulating an immediate, no-sockets
    // drain), but the Promise it resolves only settles as a microtask — so `closeIdleConnections`
    // still runs before `terminateHttpServer`'s awaited promise continues. The forced
    // `closeAllConnections()` fallback is on an unref'd real timer and never fires here.
    expect(record.mock.calls.map(([event]) => event)).toEqual([
      'close',
      'closeIdleConnections',
      'begin-native-shutdown',
      'wait-for-native-drain',
    ])
  })

  it('propagates a server.close error as a rejected terminate call', async () => {
    const addShutdownCallback = vi.fn<(callback: AsyncCallback) => number>().mockReturnValue(1)
    const closeError = new Error('close failed')
    const server = {
      close: (callback: (error?: Error) => void) => {
        callback(closeError)
      },
      closeIdleConnections: () => {},
      closeAllConnections: () => {},
    } as unknown as Parameters<typeof registerProductionApiShutdownCallbacks>[0]

    registerProductionApiShutdownCallbacks(server, {
      addShutdownCallback,
      addDrainCallback: () => 2,
      beginNativeShutdown: () => {},
      waitForNativeDrain: () => Promise.resolve(),
      log: () => {},
    })

    expect(addShutdownCallback).toHaveBeenCalledOnce()
    await expect(addShutdownCallback.mock.calls[0]![0]()).rejects.toThrow(closeError)
  })
})

describe('api shutdown logging', () => {
  it('reports shutdown progress through the shared logger by default', async () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => {})
    let drainCallback: AsyncCallback | undefined

    registerProductionApiShutdownCallbacks(http.createServer(), {
      addShutdownCallback: () => 1,
      addDrainCallback: callback => {
        drainCallback = callback
        return 2
      },
      beginNativeShutdown: () => {},
      waitForNativeDrain: () => Promise.resolve(),
    })
    await drainCallback!()

    expect(info.mock.calls).toEqual([
      ['API Server: draining native addon work...'],
      ['API Server: native addon work drained.'],
    ])
  })
})

describe('api traffic drain', () => {
  it.each([
    { deployed: true, registrations: 1 },
    { deployed: false, registrations: 0 },
  ])(
    'registers the drain only on a deployed task (deployed: $deployed)',
    ({ deployed, registrations }) => {
      const setTrafficDrain = vi.fn<(drain: AsyncCallback) => void>()

      registerProductionApiShutdownCallbacks(http.createServer(), {
        addShutdownCallback: () => 1,
        addDrainCallback: () => 2,
        deployed,
        setTrafficDrain,
      })

      expect(setTrafficDrain).toHaveBeenCalledTimes(registrations)
    },
  )

  it('still answers requests and closes each connection after its response', async () => {
    const server = http.createServer((_req, res) => res.end('ok'))
    const respond = () => {
      const req = new http.IncomingMessage(new Socket())
      const res = new http.ServerResponse(req)
      server.emit('request', req, res)
      return { connection: res.getHeader('connection'), ended: res.writableEnded }
    }
    expect(respond()).toEqual({ connection: undefined, ended: true })

    await drainApiTraffic(server, { durationMs: 0, log: () => {} })

    expect(respond()).toEqual({ connection: 'close', ended: true })
  })
})
