import Sentry from './sentry.mts'
import { logger } from '@ts-shared/utils/logger'
import { hourlyConsoleWarning } from './should-log-to-console.mts'
import { consoleContext } from './console-format.mts'

const shouldWarn = hourlyConsoleWarning()

/**
 * Record that a scheduled or reconcile job skipped its run because required configuration (e.g. a
 * bucket env var) is absent, so the job returns normally instead of throwing and being retried on
 * every tick.
 *
 * Expected in local development and other stacks that run the worker without the AWS resource
 * (./dev/servers starts every worker, but local dev has no SES inbound bucket). In a deployed
 * environment the same gap is a real misconfiguration, which is why the skip is reported rather
 * than silent: the warning below is the detector. Use this only for jobs that have no work without
 * the config; a job created by a real event (an email that arrived) should fail instead.
 */
export function recordScheduledJobConfigMissing(jobName: string, missingEnvVar: string): void {
  if (shouldWarn(`${jobName}:${missingEnvVar}`)) {
    logger.warn('Skipping scheduled job run, missing required config', {
      event: 'scheduled_job_config_missing',
      ...consoleContext({ jobName, missingEnvVar }),
    })
  }
  Sentry.captureMessage('scheduled_job_config_missing', {
    level: 'warning',
    tags: { reason: 'scheduled_job_config_missing', jobName, missingEnvVar },
  })
}
