import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { services } from './local-services.mts'
import { localServiceStatus } from './local-service-status.mts'

describe('local service status', () => {
  it('reads a fixture through the same CLI without disclosing its contents', () => {
    const output = execFileSync(
      process.execPath,
      [
        `--env-file=${join(import.meta.dirname, 'fixtures/local-service-status.fixture')}`,
        join(import.meta.dirname, 'local-service-status.mts'),
        'web',
      ],
      { env: {}, encoding: 'utf8' },
    )
    expect(output).toContain('Configured: OpenAI, SES')
    expect(output).toContain('S3, Image Lambda AWS')
    expect(output).not.toContain('fixture-secret')
  })
  it('reports every service once with all environment settings present', () => {
    const fixture = Object.fromEntries(
      services.flatMap(({ keys }) => keys.map(key => [key, 'fixture'])),
    )
    const lines = localServiceStatus(
      {
        ...fixture,
        LOCAL_S3: 'real',
        ANALYTICS_BACKEND: 'firehose',
      },
      'web',
    ).split('\n')
    expect(lines[2]).toBe('Stand-ins: none')
    const names = lines
      .slice(1, 4)
      .filter(line => line !== 'Stand-ins: none')
      .flatMap(line => line.split(': ')[1]?.split(', ') ?? [])
    expect(lines.slice(4)).toEqual([
      'OpenRouter: not set up (optional) — supply a personal eval key',
    ])
    expect(names.toSorted()).toEqual(
      services
        .map(service => service.name)
        .filter(name => name !== 'OpenRouter')
        .toSorted(),
    )
  })

  it('groups default stand-ins, keyless services and optional gaps', () => {
    const output = localServiceStatus({}, 'web')
    expect(output).toContain('Configured: none')
    expect(output).toContain(
      'Stand-ins: Vertex AI and GCS, Turnstile, S3, Image Lambda AWS, DynamoDB media, CloudFront, Bluesky OAuth',
    )
    expect(output).toContain('No key needed: API egress proxy (direct), HTTP and RSS')
    expect(output).toContain('OpenAI: not set up (optional) — OPENAI_API_KEY')
    expect(output).toContain('PostgreSQL: not set up — DATABASE_URL')
    expect(output).toContain(
      'SES inbound: not set up (optional) — LOCAL_S3=real S3_BUCKET_SES_INBOUND',
    )
    expect(output).toContain(
      'Copyright evidence: not set up (optional) — LOCAL_S3=real S3_BUCKET_COPYRIGHT_EVIDENCE',
    )
  })

  it.each(['backend', 'unknown', undefined])('reports optional storage gaps in %s mode', mode => {
    const output = localServiceStatus({}, mode)
    expect(output.split('\n')[2]).not.toMatch(/S3|Image Lambda AWS/)
    expect(output).toContain('S3: not set up (optional) — S3_BUCKET_IMAGES')
    expect(output).toContain('S3_AWS_ACCESS_KEY_ID S3_AWS_SECRET_ACCESS_KEY')
    expect(output).toContain(
      'Image Lambda AWS: not set up (optional) — S3_BUCKET_IMAGES S3_BUCKET_RENDERS AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY',
    )
  })

  it('keeps emulated storage separate from real-only features and local analytics', () => {
    const output = localServiceStatus(
      {
        LOCAL_S3: 'emulator',
        ANALYTICS_BACKEND: 'local',
        S3_BUCKET_SES_INBOUND: 'fixture',
        S3_BUCKET_COPYRIGHT_EVIDENCE: 'fixture',
        S3_AWS_ACCESS_KEY_ID: 'fixture',
        S3_AWS_SECRET_ACCESS_KEY: 'fixture',
      },
      'web',
    )
    expect(output).toContain('S3, Image Lambda AWS, Firehose (local files)')
    expect(output).not.toContain('FIREHOSE_AWS')
    expect(output).toContain('SES inbound: not set up (optional) — LOCAL_S3=real\n')
    expect(output).toContain('Copyright evidence: not set up (optional) — LOCAL_S3=real\n')
  })

  it.each([
    ['web', 'real'],
    ['backend', undefined],
  ])('leaves the media services opt-in in %s mode with LOCAL_S3=%s', (mode, localS3) => {
    const output = localServiceStatus({ LOCAL_S3: localS3 }, mode)
    expect(output.split('\n')[2]).not.toMatch(/DynamoDB media|CloudFront/)
    expect(output).toContain(
      'DynamoDB media: not set up (optional) — MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED',
    )
    expect(output).toContain(
      'CloudFront: not set up (optional) — MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID',
    )
  })

  it('reports real bucket and credential gaps for both clients', () => {
    const output = localServiceStatus(
      {
        LOCAL_S3: 'real',
        S3_BUCKET_IMAGES: 'fixture',
        ANALYTICS_BACKEND: 'firehose',
      },
      'web',
    )
    expect(output).toContain('S3: not set up — S3_BUCKET_IMAGE_UPLOADS')
    expect(output).toContain('S3_BUCKET_QUARANTINE S3_AWS_ACCESS_KEY_ID S3_AWS_SECRET_ACCESS_KEY')
    expect(output).toContain(
      'Image Lambda AWS: not set up — S3_BUCKET_RENDERS AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY',
    )
    expect(output).toContain(
      'Firehose: not set up (optional) — FIREHOSE_AWS_ACCESS_KEY_ID FIREHOSE_AWS_SECRET_ACCESS_KEY',
    )
    expect(output).not.toContain('LOCAL_S3=real')
  })

  it('reports incomplete settings without mixing AWS credential pairs', () => {
    const output = localServiceStatus(
      {
        STRIPE_SECRET_KEY: 'fixture',
        STRIPE_PUBLISHABLE_KEY: ' ',
        VERTEX_API_BASE_URL: 'fixture',
        AWS_ACCESS_KEY_ID: 'fixture',
        SES_AWS_SECRET_ACCESS_KEY: 'fixture',
        ANTHROPIC_AUTH_TOKEN: 'fixture',
      },
      'web',
    )
    expect(output).toContain('Stripe: not set up (optional) — STRIPE_PUBLISHABLE_KEY\n')
    expect(output).toContain('Vertex AI and GCS: not set up (optional) — VERTEX_PROJECT_ID')
    expect(output).toContain('SES: not set up (optional) — SES_AWS_ACCESS_KEY_ID\n')
    expect(output).toContain('Configured: Anthropic')
  })

  it('produces identical output regardless of secret contents or length', () => {
    const render = (secret: string) =>
      localServiceStatus({ OPENAI_API_KEY: secret, STRIPE_SECRET_KEY: secret }, 'web')
    const output = render('fixture-secret-never-print')
    expect(output).toBe(render('x'))
    expect(output).not.toContain('fixture-secret-never-print')
  })
})
