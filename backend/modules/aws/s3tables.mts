import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import {
  CreateTableCommand,
  GetTableCommand,
  ListTablesCommand,
  S3TablesClient,
  type CreateTableCommandInput,
  type GetTableCommandInput,
  type GetTableCommandOutput,
  type ListTablesCommandInput,
  type ListTablesCommandOutput,
} from '@aws-sdk/client-s3tables'
import { getReceiverBoundProperty } from '@modules/utils/receiver-bound-property'
import { AWS_DUALSTACK_CLIENT_CONFIG } from '@vouchington/aws/request-handler'
import { AWS_REGION, createResponseBodyBoundAwsRequestHandler } from './config.mts'

export type { CreateTableCommandInput }

// Table administration runs as the task's own role, so both clients use the default credential
// chain rather than a service-specific key pair.
let s3TablesClient: S3TablesClient | undefined
let tableStorageClient: S3Client | undefined

export const S3TablesCatalogClient = new Proxy({} as S3TablesClient, {
  get(targetObject, prop) {
    if (prop in targetObject) {
      return getReceiverBoundProperty(targetObject, prop)
    }
    return getReceiverBoundProperty(getS3TablesClient(), prop)
  },
})

/* no-mistakes: integration=aws */
export async function listS3Tables(
  input: ListTablesCommandInput,
): Promise<ListTablesCommandOutput> {
  return S3TablesCatalogClient.send(new ListTablesCommand(input))
}

/* no-mistakes: integration=aws */
export async function createS3Table(input: CreateTableCommandInput): Promise<void> {
  await S3TablesCatalogClient.send(new CreateTableCommand(input))
}

/* no-mistakes: integration=aws */
export async function getS3Table(input: GetTableCommandInput): Promise<GetTableCommandOutput> {
  return S3TablesCatalogClient.send(new GetTableCommand(input))
}

/** Reads a table's Iceberg metadata JSON from the `s3://` location S3 Tables reports for it. */
/* no-mistakes: integration=aws */
export async function readS3TableMetadata(metadataLocation: string): Promise<string> {
  const { protocol, host, pathname } = new URL(metadataLocation)
  if (protocol !== 's3:') throw new Error(`Not an s3:// metadata location: ${metadataLocation}`)
  tableStorageClient ??= new S3Client(clientConfig())
  const output = await tableStorageClient.send(
    new GetObjectCommand({ Bucket: host, Key: pathname.slice(1) }),
  )
  if (!output.Body) throw new Error(`Empty table metadata: ${metadataLocation}`)
  return output.Body.transformToString()
}

function getS3TablesClient(): S3TablesClient {
  s3TablesClient ??= new S3TablesClient(clientConfig())
  return s3TablesClient
}

function clientConfig() {
  return {
    region: AWS_REGION,
    requestHandler: createResponseBodyBoundAwsRequestHandler(),
    ...AWS_DUALSTACK_CLIENT_CONFIG,
  }
}
