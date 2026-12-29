import { createServer } from 'node:http'
import { describe, expect, it } from 'vitest'
import { listenOnLoopbackEphemeralPort } from '../test-helpers/ephemeral-listener.mts'
import { takeResponseContractViolations } from '../test-helpers/api/response-contract-enforcement.mts'
import { createRequest } from '../test-helpers/api/server.mts'

async function requestUndeclaredField() {
  await using server = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ unexpected: true }))
  })
  const address = await listenOnLoopbackEphemeralPort(server)
  await createRequest(address).get('/api/v1/users').expect(200)
}

describe('API response contract wiring', () => {
  it('records undeclared fields from createRequest', async () => {
    await requestUndeclaredField()

    expect(takeResponseContractViolations()).toEqual([
      'GET:/api/v1/users (200) sent fields its response contract does not declare: .unexpected',
    ])
  })

  // Leave the same violation for the registered afterEach hook to drain and throw.
  it.fails('fails the receiving test when the violation is still pending', requestUndeclaredField)
})
