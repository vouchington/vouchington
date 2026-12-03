import { SQSClient } from '@modules/aws'
import { recordSqsConsumerConfigMissing } from '@modules/on-error'
import {
  createSqsClientPort,
  createSqsConsumer,
  type SqsConsumer,
} from '@vouchington/worker-runtime/sqs'
import { processStripeEventsSqsMessage } from './processors.mts'

const QUEUE_NAME = 'stripe-events-sqs'

// The queue and its ECS task env var (vouchington-infra/opentofu/sqs-event-ingress.tf,
// vouchington-infra/opentofu/ecs-worker.tf) receive Stripe events via EventBridge
// (vouchington-infra/opentofu/stripe-eventbridge.tf); delivery depends on the per-environment
// partner source variable. Read the URL lazily so a missing value (e.g. local dev without the var
// set) reports a gap instead of throwing at module-eval time and taking down every other
// worker-io/worker-cpu queue with it (same reasoning as loadEmbeddingBatchSqs).
export async function loadStripeEventsSqs(): Promise<SqsConsumer | null> {
  const queueUrl = process.env.STRIPE_EVENTS_SQS_QUEUE_URL
  if (!queueUrl) {
    recordSqsConsumerConfigMissing(QUEUE_NAME, 'STRIPE_EVENTS_SQS_QUEUE_URL')
    return null
  }

  return createSqsConsumer({
    name: QUEUE_NAME,
    handleMessage: processStripeEventsSqsMessage,
    port: createSqsClientPort(SQSClient, queueUrl),
  })
}
