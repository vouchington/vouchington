import {
  AthenaClient,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  StartQueryExecutionCommand,
  StopQueryExecutionCommand,
  type GetQueryExecutionCommandInput,
  type GetQueryExecutionCommandOutput,
  type GetQueryResultsCommandInput,
  type GetQueryResultsCommandOutput,
  type StartQueryExecutionCommandInput,
  type StartQueryExecutionCommandOutput,
  type StopQueryExecutionCommandInput,
} from '@aws-sdk/client-athena'
import { getReceiverBoundProperty } from '@modules/utils/receiver-bound-property'
import { AWS_DUALSTACK_CLIENT_CONFIG } from '@vouchington/aws/request-handler'
import { AWS_REGION, createResponseBodyBoundAwsRequestHandler } from './config.mts'
import { getAthenaCredentials, hasAthenaCredentials } from './credentials.mts'

export type {
  GetQueryExecutionCommandInput,
  GetQueryExecutionCommandOutput,
  GetQueryResultsCommandInput,
  GetQueryResultsCommandOutput,
  StartQueryExecutionCommandInput,
  StartQueryExecutionCommandOutput,
  StopQueryExecutionCommandInput,
}

/* v8 ignore start -- thin AWS SDK proxy wrapper; the Athena query runner tests mock this provider boundary. */
let athenaClient: AthenaClient | undefined

export const AthenaQueryClient = new Proxy({} as AthenaClient, {
  get(targetObject, prop) {
    if (prop in targetObject) {
      return getReceiverBoundProperty(targetObject, prop)
    }
    const target = getAthenaClient()
    return getReceiverBoundProperty(target, prop)
  },
})

/* no-mistakes: integration=aws */
export async function startAthenaQueryExecution(
  input: StartQueryExecutionCommandInput,
): Promise<StartQueryExecutionCommandOutput> {
  return AthenaQueryClient.send(new StartQueryExecutionCommand(input))
}

/* no-mistakes: integration=aws */
export async function getAthenaQueryExecution(
  input: GetQueryExecutionCommandInput,
): Promise<GetQueryExecutionCommandOutput> {
  return AthenaQueryClient.send(new GetQueryExecutionCommand(input))
}

/* no-mistakes: integration=aws */
export async function getAthenaQueryResults(
  input: GetQueryResultsCommandInput,
): Promise<GetQueryResultsCommandOutput> {
  return AthenaQueryClient.send(new GetQueryResultsCommand(input))
}

/* no-mistakes: integration=aws */
export async function stopAthenaQueryExecution(
  input: StopQueryExecutionCommandInput,
): Promise<void> {
  await AthenaQueryClient.send(new StopQueryExecutionCommand(input))
}

function getAthenaClient(): AthenaClient {
  if (!athenaClient) {
    const credentials = hasAthenaCredentials() ? getAthenaCredentials() : undefined
    athenaClient = new AthenaClient({
      ...(credentials ? { credentials } : {}),
      region: AWS_REGION,
      requestHandler: createResponseBodyBoundAwsRequestHandler(),
      ...AWS_DUALSTACK_CLIENT_CONFIG,
    })
  }

  return athenaClient
}
/* v8 ignore stop */
