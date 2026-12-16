import { psql } from '@queues/psql/queues'
import { allowEmptyPartitionSplitsForTest } from '@voucha/test-helpers/operator-partition-creation-race'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { verifyDeviceJwt } from '@ts-shared/session-jwt'
import { createMigrationStatusFixture } from '@voucha/test-helpers/migration-status-fixture'

describe('POST /api/v1/psql/jobs', () => {
  it('requires completed MFA for an enrolled administrator fixture', async () => {
    const member = await createTestUser()
    const ordinary = createRequest()
    await ordinary.authenticateAs(member)
    const ordinaryDeviceToken = ordinary.authCookie.match(/(?:^|; )dt=([^;]+)/)?.[1]
    expect(ordinaryDeviceToken).toBeDefined()
    expect((await verifyDeviceJwt(ordinaryDeviceToken!))?.mfa_at).toBeUndefined()
    await ordinary.get('/api/v1/psql/migrations').expect(403)

    const user = await createTestUser({ administrator: true })
    const raw = createRequest()
    await raw.authenticateAsRaw(user)
    await raw.get('/api/v1/psql/migrations').expect(403)

    const verified = createRequest()
    await verified.authenticateAs(user)
    await createMigrationStatusFixture()
    const response = await verified.get('/api/v1/psql/migrations').expect(200)
    expect(response.body.total).toBe(2)
    expect(response.body.applied).toHaveLength(1)
    expect(response.body.pending).toEqual(['m25-owned-pending.mts'])
  })

  it('enqueues runConfigDriven and returns 200', async () => {
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .post('/api/v1/psql/jobs')
      .send({ type: 'runConfigDriven' })
      .expect(200)

    expect(response.body).toMatchObject({ success: true })
  })

  it('enqueues the remaining psql admin jobs', async () => {
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)

    for (const type of ['runMigrations', 'runViews', 'createPartitions', 'cleanupPartitions']) {
      const response = await request.post('/api/v1/psql/jobs').send({ type }).expect(200)
      expect(response.body).toMatchObject({ success: true })
    }
  })

  it('rejects malformed or misplaced classifier ranges before enqueue', async () => {
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)

    await request
      .post('/api/v1/psql/jobs')
      .send({
        type: 'createPartitions',
        classifierRange: { fromDate: '2026-02-30', toDate: '2026-03-01' },
      })
      .expect(422)
    await request
      .post('/api/v1/psql/jobs')
      .send({
        type: 'runMigrations',
        classifierRange: { fromDate: '2026-01-01', toDate: '2026-02-01' },
      })
      .expect(422)
  })

  it.each(['classifier', 'user-data-request'])(
    'checks first split admission for %s before queuing',
    async firstSplit => {
      const request = createRequest()
      await request.authenticateAs(await createTestUser({ administrator: true }))
      const body = { type: 'createPartitions', firstSplit }
      await request.post('/api/v1/psql/jobs').send(body).expect(409)
      await request
        .post('/api/v1/psql/jobs')
        .send({ ...body, type: 'cleanupPartitions' })
        .expect(422)
      await request
        .post('/api/v1/psql/jobs')
        .send({ ...body, requestRange: { fromDate: '2020-02-01', toDate: '2020-02-02' } })
        .expect(422)
      allowEmptyPartitionSplitsForTest()
      const response = await request.post('/api/v1/psql/jobs').send(body).expect(200)
      expect(response.body).toEqual({ success: true })
    },
  )

  it.each([
    { field: 'classifierRange', family: 'classifier' },
    { field: 'requestRange', family: 'request' },
  ])(
    'queues the requested $field when the parents meet their minimum',
    async ({ field, family }) => {
      const administrator = await createTestUser({ administrator: true })
      const request = createRequest()
      await request.authenticateAs(administrator)
      allowEmptyPartitionSplitsForTest()
      const range = { fromDate: '2017-05-13', toDate: '2017-05-17', maxDefaultRows: 37 }
      const id = `${family}-range__create__${range.fromDate}_${range.toDate}`
      expect(await psql.getJob(id)).toBeFalsy()
      onTestFinished(async () => {
        await (await psql.getJob(id))?.remove()
      })

      const response = await request
        .post('/api/v1/psql/jobs')
        .send({ type: 'createPartitions', [field]: range })
        .expect(200)
      expect(response.body).toEqual({ success: true })
      const job = await psql.getJob(id)
      expect(job?.name).toBe('createPartitions')
      expect(job?.data).toEqual({ [field]: range })
    },
  )

  it('refuses undersized classifier splits after authorization and allows retirement', async () => {
    const range = { fromDate: '2020-02-01', toDate: '2020-02-02', maxDefaultRows: 100 }
    const administrator = await createTestUser({ administrator: true })
    const authorizedRequest = createRequest()
    await authorizedRequest.authenticateAs(administrator)
    for (const type of ['createPartitions', 'cleanupPartitions']) {
      await authorizedRequest
        .post('/api/v1/psql/jobs')
        .send({ type, classifierRange: range })
        .expect(type === 'createPartitions' ? 409 : 200)
    }

    const regularUser = await createTestUser()
    const unauthorizedRequest = createRequest()
    await unauthorizedRequest.authenticateAs(regularUser)
    await unauthorizedRequest
      .post('/api/v1/psql/jobs')
      .send({ type: 'createPartitions', classifierRange: range })
      .expect(403)
  })

  it('refuses undersized request-history splits and rejects overlapping range families', async () => {
    const administrator = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(administrator)
    const range = { fromDate: '2020-02-01', toDate: '2020-02-02', maxDefaultRows: 100 }
    await request
      .post('/api/v1/psql/jobs')
      .send({ type: 'createPartitions', requestRange: range })
      .expect(409)
    await request
      .post('/api/v1/psql/jobs')
      .send({ type: 'cleanupPartitions', requestRange: range })
      .expect(200)
    await request
      .post('/api/v1/psql/jobs')
      .send({ type: 'createPartitions', requestRange: range, classifierRange: range })
      .expect(422)
  })
})
