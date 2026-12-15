import { describe, expect, it, vi } from 'vitest'
import { createStripeEventStreamParser, type LocalStripeEvent } from './parser.mts'
import { createFakeStripeEvent } from '../../test-helpers/stripe-listen-event.mts'

describe('createStripeEventStreamParser', () => {
  it('parses single-line, multi-line chunked JSON events, and strings containing braces', () => {
    const onEvent = vi.fn<(event: LocalStripeEvent) => void>()
    const onMalformed = vi.fn<(raw: string, err: unknown) => void>()
    const parser = createStripeEventStreamParser({ onEvent, onMalformed })

    const singleLine = JSON.stringify(createFakeStripeEvent('evt_single', 'invoice.paid'))
    const multiLine = JSON.stringify(
      {
        ...createFakeStripeEvent('evt_multi', 'customer.subscription.updated'),
        data: { object: { note: 'braces {inside} "quoted" \\\\ string' } },
      },
      null,
      2,
    )

    parser.push('Ready! You are using Stripe API Version [2025-09-30.clover].\n')
    parser.push(`${singleLine}\n`)
    parser.push(multiLine.slice(0, 35))
    parser.push(multiLine.slice(35))
    parser.push('\n')
    parser.flush()

    expect(onMalformed).not.toHaveBeenCalled()
    expect(onEvent.mock.calls.map(([event]) => event.id)).toEqual(['evt_single', 'evt_multi'])
  })

  it('reports malformed or non-event JSON objects without halting subsequent events', () => {
    const onEvent = vi.fn<(event: LocalStripeEvent) => void>()
    const onMalformed = vi.fn<(raw: string, err: unknown) => void>()
    const parser = createStripeEventStreamParser({ onEvent, onMalformed })

    const valid = JSON.stringify(createFakeStripeEvent('evt_after_bad', 'invoice.paid'))
    parser.push('{"not":"an event"}\n{broken json}\n')
    parser.push(`${valid}\n`)
    parser.flush()

    expect(onMalformed).toHaveBeenCalledTimes(2)
    expect(onEvent.mock.calls.map(([event]) => event.id)).toEqual(['evt_after_bad'])
  })
})

describe('createStripeEventStreamParser stray braces', () => {
  it('drops an unterminated object instead of swallowing the events that follow', () => {
    const onEvent = vi.fn<(event: LocalStripeEvent) => void>()
    const onMalformed = vi.fn<(raw: string, err: unknown) => void>()
    const parser = createStripeEventStreamParser({ onEvent, onMalformed })

    const compact = JSON.stringify(createFakeStripeEvent('evt_compact', 'invoice.paid'))
    const pretty = JSON.stringify(createFakeStripeEvent('evt_pretty', 'invoice.paid'), null, 2)
    parser.push(`{ stray brace from a status line\n${compact}\n${pretty}\n`)
    parser.flush()

    expect(onMalformed.mock.calls.map(([raw]) => raw)).toEqual([
      '{ stray brace from a status line\n',
    ])
    expect(onEvent.mock.calls.map(([event]) => event.id)).toEqual(['evt_compact', 'evt_pretty'])
  })
})
