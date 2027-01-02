import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatLogLine, logger } from './logger.mts'

describe('structured logger', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('writes one JSON line for hostile values', () => {
    const circular: Record<string, unknown> = { name: 'loop' }
    circular.self = circular
    const shared = { id: 1 }
    const fields = {
      event: 'probe',
      message: 'must not replace the header',
      text: 'first\nsecond\r\nthird',
      big: 10n,
      circular,
      both: [shared, shared],
      get broken(): string {
        throw new Error('getter failed')
      },
    }

    const line = formatLogLine('warn', 'Hostile values', fields)

    expect(line).not.toMatch(/[\r\n]/)
    expect(JSON.parse(line)).toEqual({
      timestamp: expect.any(String),
      level: 'warn',
      message: 'Hostile values',
      event: 'probe',
      text: 'first\nsecond\r\nthird',
      big: '10',
      circular: { name: 'loop', self: '[Circular]' },
      both: [{ id: 1 }, { id: 1 }],
      broken: '[Unserializable]',
    })
  })

  it('serializes an error with its code, stack and cause', () => {
    const cause = new TypeError('inner')
    const err = Object.assign(new Error('outer', { cause }), {
      code: 'E_OUTER',
      extra: { private: 'not written' },
    })

    const record = JSON.parse(formatLogLine('error', 'Failed', { err }))

    expect(record.err).toEqual({
      name: 'Error',
      message: 'outer',
      code: 'E_OUTER',
      stack: err.stack,
      cause: { name: 'TypeError', message: 'inner', stack: cause.stack },
    })
  })

  it('writes a JSON string when deployed and readable values in development', () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.stubEnv('CI', '')

    vi.stubEnv('NODE_ENV', 'production')
    logger.info('Started', { port: 3000 })
    vi.stubEnv('NODE_ENV', 'development')
    logger.info('Started', { port: 3000 })

    expect(JSON.parse(output.mock.calls[0]![0])).toMatchObject({ message: 'Started', port: 3000 })
    expect(output.mock.calls[1]).toEqual(['Started', { port: 3000 }])
  })

  it('writes JSON when the environment is unknown', () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {})

    vi.stubEnv('CI', '')
    vi.stubEnv('NODE_ENV', undefined)
    logger.info('Started')
    vi.stubGlobal('process', undefined)
    try {
      logger.info('Started')
    } finally {
      vi.unstubAllGlobals()
    }

    expect(output.mock.calls.map(([line]) => JSON.parse(line).message)).toEqual([
      'Started',
      'Started',
    ])
  })

  it('never throws when the fields or the console fail', () => {
    const unreadable = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error('no keys')
        },
      },
    )
    expect(JSON.parse(formatLogLine('error', 'Failed', unreadable))).toMatchObject({
      message: 'Failed',
      log_error: 'unserializable fields',
    })

    vi.spyOn(console, 'log').mockImplementation(() => {
      throw new Error('stdout closed')
    })
    expect(() => logger.info('Started')).not.toThrow()
  })
})
