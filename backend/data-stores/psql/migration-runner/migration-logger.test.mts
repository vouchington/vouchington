import { logger } from '@ts-shared/utils/logger'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { migrationLogger } from './migration-logger.mts'

describe('migrationLogger', () => {
  afterEach(() => vi.restoreAllMocks())

  it('formats a printf line into one record with a fixed message', () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => {})

    migrationLogger.log('Migration %s complete!', 'example.sql')

    expect(info).toHaveBeenCalledExactlyOnceWith('Database migration output', {
      detail: 'Migration example.sql complete!',
    })
  })

  it('keeps a lone Error as err rather than printing its database properties', () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const failure = Object.assign(new Error('view failed'), { detail: 'Key (id)=(1) exists.' })

    migrationLogger.error(failure)

    expect(error).toHaveBeenCalledExactlyOnceWith('Database migration error', { err: failure })
  })
})
