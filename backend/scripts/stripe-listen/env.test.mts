import { describe, expect, it } from 'vitest'
import { assertLocalStripeListenEnv, stripeListenExtraArgs } from './env.mts'

describe('assertLocalStripeListenEnv', () => {
  it.each(['localhost', '127.0.0.1', '[::1]'])(
    'accepts local development DATABASE_URL on %s',
    host => {
      expect(() =>
        assertLocalStripeListenEnv({
          NODE_ENV: 'development',
          DATABASE_URL: `postgres://postgres:postgres@${host}:5432/voucha`,
        }),
      ).not.toThrow()
    },
  )

  it('rejects production or staging environments', () => {
    expect(() =>
      assertLocalStripeListenEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/voucha',
      }),
    ).toThrow(/NODE_ENV=production/)

    expect(() =>
      assertLocalStripeListenEnv({
        ENVIRONMENT: 'staging',
        DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/voucha',
      }),
    ).toThrow(/ENVIRONMENT=staging/)
  })

  it('rejects missing, remote, or libpq-overridden DATABASE_URL', () => {
    expect(() => assertLocalStripeListenEnv({ NODE_ENV: 'development' })).toThrow(/DATABASE_URL/)
    expect(() =>
      assertLocalStripeListenEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://user:pass@db.voucha.internal:5432/voucha',
      }),
    ).toThrow(/local PostgreSQL/)
    expect(() =>
      assertLocalStripeListenEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://localhost:5432/voucha?hostaddr=198.51.100.2',
      }),
    ).toThrow(/local PostgreSQL/)
  })
})

describe('stripeListenExtraArgs', () => {
  it('drops the separator pnpm forwards and keeps real flags', () => {
    expect(stripeListenExtraArgs(['--', '--events', 'invoice.paid'])).toEqual([
      '--events',
      'invoice.paid',
    ])
    expect(stripeListenExtraArgs(['--events', 'invoice.paid'])).toEqual([
      '--events',
      'invoice.paid',
    ])
    expect(stripeListenExtraArgs([])).toEqual([])
  })
})
