export function createFakeStripeEvent(id: string, type: string) {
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
  }
}
