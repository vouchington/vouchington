import { buildSignatureHeaders as buildPlatformSignatureHeaders } from '@vouchington/server-utils/http-signatures'

export interface SignatureHeaders {
  digest: string
  signature: string
  date: string
}

const SIGNED_HEADERS = ['(request-target)', 'host', 'date', 'digest'] as const

export function buildSignatureHeaders(
  method: string,
  url: string,
  body: string | Buffer,
  keyId: string,
  privateKeyPem: string,
): SignatureHeaders {
  return buildPlatformSignatureHeaders({
    method,
    url,
    body,
    keyId,
    privateKeyPem,
    signedHeaders: SIGNED_HEADERS,
    algorithm: 'rsa-sha256',
  })
}

/** Signs a GET. It has no body, so no digest is signed or sent. */
export function buildGetSignatureHeaders(
  url: string,
  keyId: string,
  privateKeyPem: string,
): Pick<SignatureHeaders, 'signature' | 'date'> {
  const { signature, date } = buildPlatformSignatureHeaders({
    method: 'GET',
    url,
    body: '',
    keyId,
    privateKeyPem,
    signedHeaders: ['(request-target)', 'host', 'date'],
    algorithm: 'rsa-sha256',
  })
  return { signature, date }
}

export function withSignatureHeaders(
  headers: Record<string, string>,
  signatureHeaders: SignatureHeaders,
): Record<string, string> {
  return {
    ...headers,
    digest: signatureHeaders.digest,
    signature: signatureHeaders.signature,
    date: signatureHeaders.date,
  }
}
