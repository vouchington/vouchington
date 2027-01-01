import { SignatureV4 } from '@smithy/signature-v4'
import { AWS_REGION } from './config.mts'
import { S3TablesCatalogClient } from './s3tables.mts'

const REQUEST_TIMEOUT_MS = 30_000
const MAX_ERROR_BODY_CHARS = 500

/** An Iceberg REST `CommitTableRequest`: applied only if every requirement still holds. */
export interface IcebergTableCommit {
  requirements: Array<{ type: string } & Record<string, unknown>>
  updates: Array<{ action: string } & Record<string, unknown>>
}

/** The table changed after the commit was built; build it again from the current metadata. */
export class IcebergCommitConflictError extends Error {
  override readonly name = 'IcebergCommitConflictError'
}

/**
 * Commits a metadata change through the S3 Tables Iceberg REST endpoint, which the AWS SDK has no
 * client for. A 5xx answer leaves it unknown whether the commit landed.
 */
/* no-mistakes: integration=aws */
export async function commitS3TableUpdate(
  {
    tableBucketARN,
    namespace,
    name,
    commit,
  }: { tableBucketARN: string; namespace: string; name: string; commit: IcebergTableCommit },
  { endpoint = `https://s3tables.${AWS_REGION}.api.aws` }: { endpoint?: string } = {},
): Promise<void> {
  const url = new URL(
    `/iceberg/v1/${encodeURIComponent(tableBucketARN)}/namespaces/${namespace}/tables/${name}`,
    endpoint,
  )
  const body = JSON.stringify(commit)
  const { credentials, sha256 } = S3TablesCatalogClient.config
  const signer = new SignatureV4({ service: 's3tables', region: AWS_REGION, credentials, sha256 })
  const { headers } = await signer.sign({
    method: 'POST',
    protocol: url.protocol,
    hostname: url.hostname,
    path: url.pathname,
    query: {},
    headers: { host: url.host, 'content-type': 'application/json' },
    body,
  })

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const text = await response.text()
  if (response.ok) return
  const message = `S3 Tables commit to ${namespace}.${name} failed with ${response.status}: ${text.slice(0, MAX_ERROR_BODY_CHARS)}`
  if (response.status === 409) throw new IcebergCommitConflictError(message)
  throw new Error(message)
}
