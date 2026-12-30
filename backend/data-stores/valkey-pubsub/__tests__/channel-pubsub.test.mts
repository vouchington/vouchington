import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { createChannelPubSub } from '../channel-pubsub.mts'

const channelPrefix = 'test:valkey:channel-pubsub'

describe('createChannelPubSub', () => {
  // Glide can retain sockets for several seconds after close. Reuse one owner
  // per codec across independent keys. Terminal shutdown needs its own owner.
  const json = createChannelPubSub<{ x: string }>(channelPrefix)
  const custom = createChannelPubSub<number>(channelPrefix, {
    serialize: value => (value === 0 ? 'malformed' : `value:${value}`),
    deserialize: payload => {
      if (!payload.startsWith('value:')) throw new Error('Missing value prefix')
      return Number(payload.slice(6))
    },
  })

  let cleanup: Array<() => void | Promise<void>> = []

  afterEach(async () => {
    for (const fn of cleanup.toReversed()) {
      await fn()
    }
    cleanup = []
  })
  afterAll(async () => {
    await Promise.all([json.close(), custom.close()])
  })

  function trackClose<T extends { close(): void | Promise<void> }>(subscription: T): T {
    cleanup.push(() => subscription.close())
    return subscription
  }

  it('publishes and receives JSON payloads', async () => {
    const key = randomUUID()
    const sub = trackClose(await json.subscribe(key))
    const received = nextMessage<{ x: string }>(sub.setHandler)
    await json.publish(key, { x: 'hello' })
    await expect(received).resolves.toEqual({ x: 'hello' })
  })

  it('replays buffered messages after a handler is installed', async () => {
    const key = randomUUID()
    const sub = trackClose(await json.subscribe(key))
    const ready = nextMessage<{ x: string }>(sub.setHandler)
    await json.publish(key, { x: 'ready' })
    await expect(ready).resolves.toEqual({ x: 'ready' })
    sub.setHandler(null)

    const probe = trackClose(await json.subscribe(key))
    const seen = nextMessage<{ x: string }>(probe.setHandler)
    await json.publish(key, { x: 'buffered' })
    await seen

    const received: Array<{ x: string }> = []
    sub.setHandler(value => {
      received.push(value)
    })
    expect(received).toEqual([{ x: 'buffered' }])
  })

  it('supports custom serializers and deserializers', async () => {
    const key = randomUUID()
    const sub = trackClose(await custom.subscribe(key))
    const received = nextMessage<number>(sub.setHandler)
    await custom.publish(key, 99)
    await expect(received).resolves.toEqual(99)
  })

  it('delivers a message to every active subscription for the same key', async () => {
    const key = randomUUID()
    const subA = trackClose(await json.subscribe(key))
    const subB = trackClose(await json.subscribe(key))
    const receivedA = nextMessage<{ x: string }>(subA.setHandler)
    const receivedB = nextMessage<{ x: string }>(subB.setHandler)
    await json.publish(key, { x: 'both' })
    expect(await receivedA).toEqual({ x: 'both' })
    expect(await receivedB).toEqual({ x: 'both' })
  })

  it('contains decode failures and keeps the subscription usable', async () => {
    const key = randomUUID()
    const sub = trackClose(await custom.subscribe(key))
    const received = nextMessage<number>(sub.setHandler)

    await custom.publish(key, 0)
    await custom.publish(key, 1)
    await expect(received).resolves.toBe(1)
  })

  it('rejects direct subscriber closure while subscriptions are active', async () => {
    const subscription = trackClose(await json.subscribe(randomUUID()))

    await expect(json.closeSubscriber()).rejects.toThrow(
      'Cannot close subscriber while subscriptions are active',
    )

    await subscription.close()
  })

  it('owner shutdown closes active subscriptions safely and is terminal', async () => {
    const pubSub = createChannelPubSub<{ x: number }>(channelPrefix)
    cleanup.push(() => pubSub.close())
    const key = randomUUID()
    const subscription = await pubSub.subscribe(key)

    await Promise.all([pubSub.close(), pubSub.close()])

    await expect(subscription.close()).resolves.toBeUndefined()
    await expect(pubSub.publish(key, { x: 42 })).rejects.toThrow('Channel pub/sub is closed')
    await expect(pubSub.subscribe(key)).rejects.toThrow('Channel pub/sub is closed')
  })
})

function nextMessage<T>(setHandler: (handler: (value: T) => void) => void): Promise<T> {
  return new Promise(resolve => {
    setHandler(value => {
      resolve(value)
    })
  })
}
