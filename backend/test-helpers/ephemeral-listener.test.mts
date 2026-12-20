import { createServer } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { listenOnLoopbackEphemeralPort } from './ephemeral-listener.mts'

describe('listenOnLoopbackEphemeralPort', () => {
  it('falls back to IPv4 when the host cannot bind IPv6', async () => {
    const server = createServer()
    const listen = vi.spyOn(server, 'listen').mockImplementationOnce(() => {
      throw Object.assign(new Error('unsupported'), { code: 'EAFNOSUPPORT' })
    })
    try {
      const address = await listenOnLoopbackEphemeralPort(server)
      expect(address.host).toBe('127.0.0.1')
      expect(server.address()).toMatchObject({ address: address.host, port: address.port })
      expect(listen).toHaveBeenNthCalledWith(1, 0, '::1')
    } finally {
      server.close()
    }
  })

  it('propagates unrelated errors without retrying on IPv4', async () => {
    const server = createServer()
    const denied = Object.assign(new Error('denied'), { code: 'EACCES' })
    const listen = vi.spyOn(server, 'listen').mockImplementationOnce(() => {
      throw denied
    })
    await expect(listenOnLoopbackEphemeralPort(server)).rejects.toBe(denied)
    expect(listen).toHaveBeenCalledTimes(1)
  })
})
