import { describe, expect, it } from 'vitest'
import { getValkeyClientByUrl } from 'valkyries'
import { sessionValkeyClient } from './clients.mts'
import { config } from '@data-stores/valkey-core/config'

describe('valkey clients facade', () => {
  it('uses a primary Valkey client for sessions', () => {
    expect(getValkeyClientByUrl(config.session_url, { readFrom: 'primary' })).toBe(
      sessionValkeyClient,
    )
  })
})
