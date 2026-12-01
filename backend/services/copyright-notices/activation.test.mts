import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertCopyrightIntakeEnabled, isCopyrightIntakeAvailable } from './activation.mts'
import { prepublishCopyrightImagePlacementDenial } from './action-delivery-edge.mts'

const completeEnvironment: NodeJS.ProcessEnv = {
  COPYRIGHT_INTAKE_ENABLED: 'true',
  MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID: 'distribution-id',
  MEDIA_DELIVERY_EDGE_ENFORCEMENT_MODE: 'enforce',
  MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED: 'true',
  MEDIA_DELIVERY_REGISTRY_REGION: 'us-east-1',
  MEDIA_DELIVERY_REGISTRY_TABLE: 'media-delivery-registry',
  S3_BUCKET_COPYRIGHT_EVIDENCE: 'copyright-evidence',
  SES_COPYRIGHT_REPLY_TO: 'tests+copyright-reply@voucha.ai',
  SES_COPYRIGHT_SOURCE_EMAIL: 'tests+copyright-source@voucha.ai',
}

describe('copyright intake activation', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('refuses a legal edge action when publication is disabled', async () => {
    vi.stubEnv('MEDIA_DELIVERY_EDGE_ENFORCEMENT_MODE', 'off')
    vi.stubEnv('MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED', 'false')
    await expect(
      prepublishCopyrightImagePlacementDenial(
        {
          placementId: '00000000-0000-7000-8000-000000000001',
          revision: 1,
          imageId: '00000000-0000-7000-8000-000000000002',
        },
        {},
      ),
    ).rejects.toThrow('Media delivery enforcement requires both registry publication')
  })

  it('refuses copyright intake in report mode', () => {
    expect(() =>
      assertCopyrightIntakeEnabled({
        ...completeEnvironment,
        MEDIA_DELIVERY_EDGE_ENFORCEMENT_MODE: 'report',
      }),
    ).toThrow('Copyright media delivery enforcement is not configured')
  })

  it('accepts a fully configured legal delivery boundary', () => {
    expect(() => assertCopyrightIntakeEnabled(completeEnvironment)).not.toThrow()
  })

  it.each([
    'MEDIA_DELIVERY_EDGE_ENFORCEMENT_MODE',
    'MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED',
    'MEDIA_DELIVERY_REGISTRY_TABLE',
    'MEDIA_DELIVERY_REGISTRY_REGION',
    'MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID',
  ])('fails closed when %s is absent', key => {
    expect(() =>
      assertCopyrightIntakeEnabled({ ...completeEnvironment, [key]: undefined }),
    ).toThrow('Copyright media delivery enforcement is not configured')
  })

  it('reports availability the way the intake guard decides it', () => {
    expect(isCopyrightIntakeAvailable(completeEnvironment)).toBe(true)
    expect(
      isCopyrightIntakeAvailable({ ...completeEnvironment, COPYRIGHT_INTAKE_ENABLED: '' }),
    ).toBe(false)
    expect(
      isCopyrightIntakeAvailable({ ...completeEnvironment, S3_BUCKET_COPYRIGHT_EVIDENCE: '' }),
    ).toBe(false)
  })
})
