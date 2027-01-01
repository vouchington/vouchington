import Sentry from './sentry.mts'
import { logger } from '@ts-shared/utils/logger'
import { shouldLogToConsole } from './should-log-to-console.mts'
import { consoleContext } from './console-format.mts'

/**
 * Record that an SQS consumer's required configuration (e.g. a queue URL env var) is absent, so
 * its SqsConsumerDefinition.load() returns null and loadSqsConsumers() proceeds without it,
 * rather than crash-looping the whole worker-io/worker-cpu process over one unconfigured
 * consumer.
 *
 * Expected in local development, where AWS-backed SQS consumers are unconditionally selected by
 * ./dev/servers' WORKER_QUEUE_CLASS=all selection but have no local queue URL by default. In a deployed
 * environment the same gap is a real misconfiguration; the queue's own *_queue_age CloudWatch
 * alarm (vouchington-infra/opentofu/monitoring.tf) is the durable detector for "nothing is reading this queue" if
 * this message is missed.
 */
export function recordSqsConsumerConfigMissing(queueName: string, missingEnvVar: string): void {
  if (shouldLogToConsole()) {
    logger.warn('Skipping SQS consumer, missing required config', {
      event: 'sqs_consumer_config_missing',
      ...consoleContext({ queueName, missingEnvVar }),
    })
  }
  Sentry.captureMessage('sqs_consumer_config_missing', {
    level: 'warning',
    tags: { reason: 'sqs_consumer_config_missing', queueName, missingEnvVar },
  })
}
