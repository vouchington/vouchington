import { classifyDeployedApiInput, REQUIRED_DEPLOYED_API_INPUTS } from './backend.mts'
import { describe, expect, it } from 'vitest'

import {
  ENV_VAR_CONTRACT,
  collectTypedEnvContractEntries,
  collectTypedEnvVarConstants,
} from './index.mts'
import {
  envContractsByName,
  envNamesForSurface,
  knownPublicEnvNames,
  knownSecretEnvNames,
} from '../test-helpers/env-contract.mts'

describe('environment contract', () => {
  it.each(REQUIRED_DEPLOYED_API_INPUTS)('requires an ECS backend declaration for %s', name => {
    expect(
      ENV_VAR_CONTRACT.some(
        entry =>
          entry.name === name &&
          entry.sourceOfTruth === 'vouchington-infra' &&
          entry.surfaces.some(surface => surface.startsWith('ecs-backend-')),
      ),
    ).toBe(true)
    expect(classifyDeployedApiInput({ name, runtimeSurfaces: [], readers: [] })).toBe('required')
  })

  it.each([
    ['TMPDIR', [], [], 'platform'],
    ['API_KEY_CHECKSUM_SECRET', ['ecs-worker-secret', 'ecs-backend-secret'], [], 'optional'],
    ['DSA_TRANSPARENCY_DATABASE_URL', ['ecs-worker-environment'], [], 'worker'],
    ['LOCAL', [], ['backend/scripts/local.mts'], undefined],
    ['WORKER_QUEUE_CLASS', [], ['backend/modules/queues/config.mts'], 'worker'],
    [
      'WORKER_QUEUE_CLASS',
      ['ecs-worker-environment'],
      ['backend/worker-runtime/lifecycle.mts'],
      'optional',
    ],
    [
      'WORKER_QUEUE_REQUEST_TIMEOUT_MS',
      [],
      ['backend/data-stores/valkey-glide-mq/glide-mq-command-client.mts'],
      'optional',
    ],
    [
      'WORKER_QUEUE_INFLIGHT_REQUESTS_LIMIT',
      [],
      ['backend/data-stores/valkey-glide-mq/glide-mq-command-client.mts'],
      'optional',
    ],
    [
      'DSA_TRANSPARENCY_DATABASE_TOKEN',
      ['ecs-worker-secret'],
      ['backend/api/replay.mts'],
      'optional',
    ],
    ['QUEUES', [], ['backend/entrypoints/worker-io/serve.mts'], 'worker'],
    ['LOG_LEVEL', [], ['backend/entrypoints/api/serve.mts'], 'optional'],
  ] as const)(
    'classifies %s for deployed API startup',
    (name, runtimeSurfaces, readers, expected) => {
      expect(classifyDeployedApiInput({ name, runtimeSurfaces, readers })).toBe(expected)
    },
  )

  it('exposes a normalized entry for every surface assignment', () => {
    expect(ENV_VAR_CONTRACT).toContainEqual(
      expect.objectContaining({
        name: 'DATABASE_URL',
        sensitivity: 'secret',
        sourceOfTruth: 'vouchington-infra',
        surfaces: ['ecs-backend-secret', 'ecs-worker-secret'],
      }),
    )
    expect(envNamesForSurface('ecs-web-environment')).toEqual(
      expect.arrayContaining(['NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY']),
    )
    expect(envNamesForSurface('ecs-worker-environment')).toEqual(
      expect.arrayContaining([
        'COPYRIGHT_INTAKE_ENABLED',
        'APPLE_APP_STORE_SERVER_API_ISSUER_ID',
        'APPLE_APP_STORE_SERVER_API_KEY_ID',
        'DATABASE_HOST',
        'SES_BOUNCE_SQS_QUEUE_URL',
        'SES_INBOUND_SQS_QUEUE_URL',
        'STRIPE_EVENTS_SQS_QUEUE_URL',
        'MEDIA_EVENTS_SQS_QUEUE_URL',
        'MEDIA_CONVERT_ROLE',
        'MEDIA_TRANSCRIPT_MODEL',
      ]),
    )
    expect(envNamesForSurface('ecs-backend-rollout-secret')).toEqual([
      'VOUCHA_BLUESKY_JWT_PRIVATE_KEYS_B64',
    ])
    expect(envNamesForSurface('ecs-worker-rollout-secret')).toEqual(
      expect.arrayContaining(['LIGHTPANDA_TOKEN']),
    )
    expect(envNamesForSurface('ecs-worker-secret')).toContain(
      'APPLE_APP_STORE_SERVER_API_PRIVATE_KEY',
    )
    expect(envNamesForSurface('ecs-backend-secret')).toContain('GOOGLE_CLIENT_SECRET')
    expect(envNamesForSurface('ecs-worker-secret')).toContain('GOOGLE_CLIENT_SECRET')
    expect(envNamesForSurface('ecs-backend-secret')).not.toContain(
      'APPLE_APP_STORE_SERVER_API_PRIVATE_KEY',
    )
  })

  it('assigns the copyright evidence bucket to both API and worker tasks', () => {
    expect(envContractsByName().get('S3_BUCKET_COPYRIGHT_EVIDENCE')).toEqual([
      expect.objectContaining({
        sourceOfTruth: 'vouchington-infra',
        sensitivity: 'internal',
        surfaces: ['ecs-backend-environment', 'ecs-worker-environment'],
      }),
    ])
  })

  it('assigns every media-delivery variable to both API and worker tasks as internal infra config', () => {
    const names = [
      'MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED',
      'MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID',
    ]
    for (const name of names) {
      expect(envContractsByName().get(name)).toEqual([
        expect.objectContaining({
          sourceOfTruth: 'vouchington-infra',
          sensitivity: 'internal',
          surfaces: ['ecs-backend-environment', 'ecs-worker-environment'],
        }),
      ])
    }
    expect(envContractsByName().get('MEDIA_DELIVERY_EDGE_ENFORCEMENT_MODE')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceOfTruth: 'vouchington-infra',
          sensitivity: 'internal',
          surfaces: ['ecs-backend-environment', 'ecs-worker-environment'],
        }),
        expect.objectContaining({
          sourceOfTruth: 'vouchington-infra',
          sensitivity: 'internal',
          surfaces: ['lambda-image-resize'],
        }),
      ]),
    )
    for (const name of ['MEDIA_DELIVERY_REGISTRY_TABLE', 'MEDIA_DELIVERY_REGISTRY_REGION']) {
      expect(envContractsByName().get(name)).toEqual([
        expect.objectContaining({
          sourceOfTruth: 'vouchington-infra',
          sensitivity: 'internal',
          surfaces: ['ecs-backend-environment', 'ecs-worker-environment'],
        }),
        expect.objectContaining({
          sourceOfTruth: 'vouchington-infra',
          sensitivity: 'internal',
          surfaces: ['lambda-image-resize'],
        }),
      ])
    }
  })

  it('keeps public identifiers out of the secret sensitivity set', () => {
    expect(knownPublicEnvNames()).toEqual(expect.arrayContaining(['GOOGLE_CLIENT_ID']))
    expect(knownPublicEnvNames()).toEqual(
      expect.arrayContaining([
        'NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY',
        'SENTRY_DSN',
        'SENTRY_TUNNEL_PREVIOUS_WEB_DSN',
        'SENTRY_WEB_DSN',
      ]),
    )
    expect(knownSecretEnvNames()).not.toContain('GOOGLE_CLIENT_ID')
    expect(knownSecretEnvNames()).not.toContain('NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY')
    expect(knownSecretEnvNames()).toContain('VOUCHA_BLUESKY_JWT_PRIVATE_KEYS_B64')
    expect(knownSecretEnvNames()).toContain('APPLE_APP_STORE_SERVER_API_PRIVATE_KEY')
    expect(knownSecretEnvNames()).toContain('LIGHTPANDA_TOKEN')
    expect(knownSecretEnvNames()).toContain('GOOGLE_CLIENT_SECRET')
    expect(knownSecretEnvNames()).not.toContain('SENTRY_DSN')
  })

  it('preserves locale-sorted sensitivity-name ordering', () => {
    for (const [sensitivity, actual] of [
      ['public', knownPublicEnvNames()],
      ['secret', knownSecretEnvNames()],
    ] as const) {
      const expected = [
        ...new Set(
          ENV_VAR_CONTRACT.filter(entry => entry.sensitivity === sensitivity).map(
            entry => entry.name,
          ),
        ),
      ].toSorted((a, b) => a.localeCompare(b))
      expect(actual).toEqual(expected)
    }
  })

  it('groups repeated names by contract entry', () => {
    const byName = envContractsByName()

    expect(byName.get('CF_WORKER_SECRET')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ surfaces: ['local-worktree'] }),
        expect.objectContaining({ surfaces: ['local-web'] }),
        expect.objectContaining({ surfaces: ['ecs-backend-secret', 'ecs-worker-secret'] }),
        expect.objectContaining({ surfaces: ['ecs-web-secret'] }),
      ]),
    )
    expect(byName.get('CF_WORKER_ROUTE')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ surfaces: ['local-worktree'] }),
        expect.objectContaining({ surfaces: ['ecs-worker-environment'] }),
      ]),
    )
    expect(byName.get('ENVIRONMENT')).toEqual(
      expect.arrayContaining([expect.objectContaining({ surfaces: ['local-worktree'] })]),
    )
  })

  it('exposes config-inventory compatibility collectors', () => {
    expect(collectTypedEnvContractEntries()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          contractKey: 'vouchington-infra:ecs-backend-secret+ecs-worker-secret:STRIPE_SECRET_KEY',
          name: 'STRIPE_SECRET_KEY',
          runtimeSurfaces: ['ecs-backend-secret', 'ecs-worker-secret'],
        }),
      ]),
    )
    expect(collectTypedEnvVarConstants()).toMatchObject({
      HASH_ENV: 'VOUCHA_OTP_TOKEN_HASH_SECRET',
      SIDELOAD_SIGNING_KEYS_ENV: 'VOUCHA_SIDELOAD_SIGNING_KEYS',
    })
  })
})
