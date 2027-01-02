import { SignatureV4 } from '@smithy/signature-v4'
import type { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { AWS_REGION } from './config.mts'
import { S3TablesCatalogClient } from './s3tables.mts'

const MAX_ERROR_BODY_CHARS = 500

/** An Iceberg REST `CommitTableRequest`: applied only if every requirement still holds. */
export interface IcebergTableCommit {
  requirements: Array<{ type: string } & Record<string, unknown>>
  updates: Array<{ action: string } & Record<string, unknown>>
}

/** S3 Tables did not accept a commit. `reason` is the start of its answer. */
export class IcebergCommitError extends Error {
  override readonly name: string = 'IcebergCommitError'
  readonly table: string
  readonly statusCode: number
  readonly reason: string

  constructor({
    table,
    statusCode,
    reason,
  }: {
    table: string
    statusCode: number
    reason: string
  }) {
    super('S3 Tables commit failed')
    this.table = table
    this.statusCode = statusCode
    this.reason = reason
  }
}

/** The table changed after the commit was built; build it again from the current metadata. */
export class IcebergCommitConflictError extends IcebergCommitError {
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
  const { statusCode, body } = await postSigned(url, JSON.stringify(commit))
  if (statusCode >= 200 && statusCode < 300) return
  const failure = {
    table: `${namespace}.${name}`,
    statusCode,
    reason: body.slice(0, MAX_ERROR_BODY_CHARS),
  }
  if (statusCode === 409) throw new IcebergCommitConflictError(failure)
  throw new IcebergCommitError(failure)
}

/** Sends through the catalog client's own request handler, so its AWS timeouts apply. */
async function postSigned(url: URL, body: string): Promise<{ statusCode: number; body: string }> {
  const { credentials, sha256, requestHandler } = S3TablesCatalogClient.config
  const signer = new SignatureV4({ service: 's3tables', region: AWS_REGION, credentials, sha256 })
  const request = await signer.sign({
    method: 'POST',
    protocol: url.protocol,
    hostname: url.hostname,
    port: url.port ? Number(url.port) : undefined,
    path: url.pathname,
    query: {},
    headers: { host: url.host, 'content-type': 'application/json' },
    body,
  })
  const { response } = await requestHandler.handle(request)
  return { statusCode: response.statusCode, body: await text(response.body as Readable) }
}
