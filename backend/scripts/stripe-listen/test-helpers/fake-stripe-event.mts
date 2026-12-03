import type { LocalStripeEvent } from '../parser.mts'

export function createFakeStripeEvent(id = 'evt_test_1', type = 'invoice.paid'): LocalStripeEvent {
  return {
    id,
    object: 'event',
    api_version: '2025-09-30.clover',
    created: 1_760_000_000,
    data: { object: { id: 'in_test_1', object: 'invoice' } },
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
  } as unknown as LocalStripeEvent
}
