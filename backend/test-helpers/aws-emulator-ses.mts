import {
  DeleteIdentityCommand,
  GetIdentityVerificationAttributesCommand,
  SESClient,
  VerifyDomainIdentityCommand,
  VerifyEmailIdentityCommand,
} from '@aws-sdk/client-ses'
import { inject, vi } from 'vitest'

const verificationBudgetMs = 4_000
const cleanupBudgetMs = 750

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
    const abortSignal = AbortSignal.timeout(cleanupBudgetMs)
    try {
      await Promise.all(
        identities.map(Identity =>
          client.send(new DeleteIdentityCommand({ Identity }), { abortSignal }),
        ),
      )
    } finally {
      client.destroy()
    }
  }

  const deadline = performance.now() + verificationBudgetMs
  const abortSignal = AbortSignal.timeout(verificationBudgetMs)
  try {
    await Promise.all([
      client.send(new VerifyDomainIdentityCommand({ Domain: domain }), { abortSignal }),
      client.send(new VerifyEmailIdentityCommand({ EmailAddress: recipient }), { abortSignal }),
    ])
    // no-mistakes-disable-next-line forbidden-calls: the SES emulator verifies asynchronously and exposes the transition through its identity status API.
    await vi.waitFor(
      async () => {
        const result = await client.send(
          new GetIdentityVerificationAttributesCommand({ Identities: identities }),
          { abortSignal },
        )
        if (
          identities.some(
            identity => result.VerificationAttributes?.[identity]?.VerificationStatus !== 'Success',
          )
        ) {
          throw new Error('The SES emulator has not verified the test identities')
        }
      },
      { timeout: Math.max(1, deadline - performance.now()), interval: 250 },
    )
  } catch (err) {
    await removeIdentities()
    throw err
  }
  return removeIdentities
}
