import { randomUUID } from 'node:crypto'
import { afterEach, describe, it, expect, onTestFinished, vi } from 'vitest'
import { membershipBillingControls } from '@services/memberships/purchase-controls'
import { getActiveMembershipCatalogFromPrimary } from '@services/memberships/provider-catalog'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestNativeMembershipProviderProduct,
  createTestSku,
  createTestUser,
  retireTestMembershipProviderProduct,
} from '@voucha/test-helpers'

const intents = '/api/v1/membership-purchase-intents'
const verifications = '/api/v1/membership-verifications'
const provider = 'apple_app_store'
async function fixture() {
  const ios = `test.ios.${randomUUID()}`
  const mac = `test.mac.${randomUUID()}`
  vi.stubEnv('APPLE_APP_STORE_APPLICATION_ID', ios)
  vi.stubEnv('APPLE_MACOS_APP_STORE_APPLICATION_ID', mac)
  onTestFinished(
    overrideDynamicConfigFieldsForTest(membershipBillingControls, {
      apple_app_store_enabled: true,
    }),
  )
  const sku = await createTestSku()
  const create = (applicationId: string, providerProductId: string) =>
    createTestNativeMembershipProviderProduct({
      membershipProductId: sku.id,
      provider,
      environment: 'test',
      applicationId,
      providerProductId,
    })
  await create(ios, 'ios.plus')
  const mapping = await create(mac, 'mac.plus')
  const request = createRequest()
  await request.authenticateAs(await createTestUser())
  const body = { provider, product_id: sku.id, idempotency_key: randomUUID() }
  return { ios, mac, create, mapping, request, body }
}
describe('Apple purchase contexts', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('lists both products under one canonical plan and binds retries to the selected bundle', async () => {
    const { ios, mac, request, body, mapping } = await fixture()
    const catalog = await getActiveMembershipCatalogFromPrimary()
    const product = catalog.find(item => item.id === body.product_id)
    expect(product?.providers.filter(item => item.provider === provider)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ application_id: ios, product_id: 'ios.plus' }),
        expect.objectContaining({ application_id: mac, product_id: 'mac.plus' }),
      ]),
    )
    await request.post(intents).send(body).expect(422)
    await request
      .post(intents)
      .send({ ...body, application_id: 'unlisted' })
      .expect(422)
    const selected = { ...body, application_id: mac }
    const first = await request.post(intents).send(selected).expect(201)
    expect(first.body.purchase_intent.launch.product_id).toBe('mac.plus')
    await request
      .post(intents)
      .send({ ...body, application_id: ios })
      .expect(409)
    await retireTestMembershipProviderProduct(mapping.id)
    const replay = await request.post(intents).send(selected).expect(200)
    expect(replay.body.purchase_intent.launch).toEqual(first.body.purchase_intent.launch)
    const other = createRequest()
    await other.authenticateAs(await createTestUser())
    await other.post(intents).send(selected).expect(400)
    const phone = await other
      .post(intents)
      .send({ ...body, application_id: ios })
      .expect(201)
    expect(phone.body.purchase_intent.launch.product_id).toBe('ios.plus')
  })
  it('refuses a mismatched purchase intent and keeps restore retries scoped to the selected app', async () => {
    const { ios, mac, request, body } = await fixture()
    const first = await request
      .post(intents)
      .send({ ...body, application_id: mac })
      .expect(201)
    const restore = {
      provider,
      application_id: mac,
      idempotency_key: randomUUID(),
      evidence: { signed_transaction_info: 'fixture-only' },
    }
    await request
      .post(verifications)
      .send({ ...restore, application_id: ios, purchase_intent_id: first.body.purchase_intent.id })
      .expect(422)
    await request.post(verifications).send(restore).expect(202)
    await request.post(verifications).send(restore).expect(200)
    await request
      .post(verifications)
      .send({ ...restore, application_id: ios })
      .expect(409)
  })
  it('rejects multiple on-sale mappings for one bundle', async () => {
    const { mac, create, request, body } = await fixture()
    await create(mac, 'second.mac.plus')
    await request
      .post(intents)
      .send({ ...body, application_id: mac })
      .expect(400)
  })
})
