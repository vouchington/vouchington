const credentialId = Buffer.from('voucha-synthetic-passkey-credential').toString('base64url')

export const syntheticOptions = {
  challenge: Buffer.alloc(32, 0x42).toString('base64url'),
  timeout: 60000,
  rpId: 'voucha.ai',
  allowCredentials: [{ id: credentialId, type: 'public-key', transports: ['internal'] }],
  userVerification: 'preferred',
}
export const syntheticAssertion = {
  id: credentialId,
  rawId: credentialId,
  type: 'public-key',
  response: {
    clientDataJSON: Buffer.from(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: Buffer.alloc(32, 0x42).toString('base64url'),
        origin: 'https://voucha.ai',
      }),
    ).toString('base64url'),
    authenticatorData: Buffer.alloc(37, 1).toString('base64url'),
    signature: Buffer.alloc(64, 2).toString('base64url'),
  },
  clientExtensionResults: {},
}
