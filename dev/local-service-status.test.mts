import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localServiceStatus, services } from './local-service-status.mts'

describe('local service status', () => {
  it('reads a fixture through the same CLI without disclosing its contents', () => {
    const output = execFileSync(
      process.execPath,
      [
        `--env-file=${join(import.meta.dirname, 'fixtures/local-service-status.fixture')}`,
        join(import.meta.dirname, 'local-service-status.mts'),
      ],
      { env: {}, encoding: 'utf8' },
    )
    expect(output).toContain('OpenAI: configured')
    expect(output).toContain('SES: configured')
    expect(output).not.toContain('fixture-secret')
  })
  it('reports every service once with all environment settings present', () => {
    const fixture = Object.fromEntries(
      services.flatMap(({ keys }) => keys.map(key => [key, 'fixture'])),
    )
    const lines = localServiceStatus(fixture).split('\n').slice(1)
    expect(lines).toHaveLength(services.length)
    for (const { name } of services) {
      expect(lines.filter(line => line.startsWith(`  ${name}: `))).toHaveLength(1)
    }
    expect(lines.join('\n')).not.toMatch(/missing|stand-in/)
  })

  it('keeps stand-ins and public services available with no settings', () => {
    const output = localServiceStatus({})
    expect(output).toContain('Vertex AI and GCS: stand-in')
    expect(output).toContain('Turnstile: stand-in')
    expect(output).toContain('OpenAI: missing OPENAI_API_KEY')
    expect(output).toContain('HN Algolia: configured (no key needed)')
  })

  it('reports incomplete settings without mixing AWS credential pairs', () => {
    const output = localServiceStatus({
      STRIPE_SECRET_KEY: 'fixture',
      STRIPE_PUBLISHABLE_KEY: ' ',
      VERTEX_API_BASE_URL: 'fixture',
      AWS_ACCESS_KEY_ID: 'fixture',
      SES_AWS_SECRET_ACCESS_KEY: 'fixture',
      ANTHROPIC_AUTH_TOKEN: 'fixture',
    })
    expect(output).toContain('Stripe: missing STRIPE_PUBLISHABLE_KEY\n')
    expect(output).toContain('Vertex AI and GCS: missing VERTEX_PROJECT_ID')
    expect(output).toContain('SES: missing SES_AWS_ACCESS_KEY_ID\n')
    expect(output).toContain('Anthropic: configured')
  })

  it('produces identical output regardless of secret contents or length', () => {
    const render = (secret: string) =>
      localServiceStatus({ OPENAI_API_KEY: secret, STRIPE_SECRET_KEY: secret })
    const output = render('fixture-secret-never-print')
    expect(output).toBe(render('x'))
    expect(output).not.toContain('fixture-secret-never-print')
  })
})
