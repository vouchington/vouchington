import { StopModelInvocationJobCommand } from '@aws-sdk/client-bedrock'
import { write } from '@data-stores/psql'
import { BedrockControlClient } from '@modules/aws/bedrock-control'

export const cleanupBatchLocks = async (batchId: string): Promise<void> => {
  await write(
    `/* cleanupBatchLocks */
    -- no-mistakes-bound postgres-bounded-statements rows<=1000000: The batch file builder limits each batch to max_requests_per_file (hard max 1000000). The cleanup deletes only lock rows copied from that batch file.
    DELETE FROM bedrock_embedding_batch_entities
    WHERE batch_id = $1
  `,
    [batchId],
  )
}

/* no-mistakes: integration=bedrock */
export async function stopBedrockBatch(jobArn: string): Promise<void> {
  await BedrockControlClient.send(
    new StopModelInvocationJobCommand({
      jobIdentifier: jobArn,
    }),
  )
}
