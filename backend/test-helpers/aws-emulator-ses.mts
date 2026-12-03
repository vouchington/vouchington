import {
  DeleteIdentityCommand,
  GetIdentityVerificationAttributesCommand,
  SESClient,
  VerifyDomainIdentityCommand,
  VerifyEmailIdentityCommand,
} from '@aws-sdk/client-ses'
import { inject, vi } from 'vitest'

export async function verifyEmulatorSesIdentities(domain: string, recipient: string) {
  const emulator = inject('awsEmulator')
  if (!emulator) {
    throw new Error('SES identity setup requires the local AWS emulator')
  }
  const client = new SESClient({
    endpoint: emulator.endpoint,
    region: emulator.region,
    credentials: { accessKeyId: emulator.accessKeyId, secretAccessKey: emulator.secretAccessKey },
  })
  const identities = [domain, recipient]
  async function removeIdentities() {
    try {
      await Promise.all(
        identities.map(Identity => client.send(new DeleteIdentityCommand({ Identity }))),
      )
    } finally {
      client.destroy()
    }
  }

  try {
    await Promise.all([
      client.send(new VerifyDomainIdentityCommand({ Domain: domain })),
      client.send(new VerifyEmailIdentityCommand({ EmailAddress: recipient })),
    ])
    // no-mistakes-disable-next-line forbidden-calls: the SES emulator verifies asynchronously and exposes the transition through its identity status API.
    await vi.waitFor(
      async () => {
        const result = await client.send(
          new GetIdentityVerificationAttributesCommand({ Identities: identities }),
        )
        if (
          identities.some(
            identity => result.VerificationAttributes?.[identity]?.VerificationStatus !== 'Success',
          )
        ) {
          throw new Error('The SES emulator has not verified the test identities')
        }
      },
      { timeout: 4_500, interval: 250 },
    )
  } catch (err) {
    await removeIdentities()
    throw err
  }
  return removeIdentities
}
