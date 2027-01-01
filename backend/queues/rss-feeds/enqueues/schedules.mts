import { defineScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import {
  RSS_FEEDS_DISPATCH_JOB,
  RSS_FEEDS_WEBSUB_DISPATCH_JOB,
} from '@queues/background/enqueues/rss-feeds-jobs'
import { RSS_FEEDS_ORDERING } from '../config.mts'
import { enqueueDispatchRssFeeds, enqueueDispatchWebsubRequests } from '../enqueues.mts'

export const scheduledJobManifest = defineScheduledJobManifest(BACKGROUND_QUEUE_NAME, [
  {
    schedulerId: 'dispatchRssFeeds',
    repeat: { pattern: '* * * * *' },
    template: {
      name: RSS_FEEDS_DISPATCH_JOB.name,
      data: {},
      opts: toSchedulerTemplateOptions({
        ...RSS_FEEDS_DISPATCH_JOB.options,
        ordering: RSS_FEEDS_ORDERING.dispatcher,
      }),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: 'dispatchRssFeeds',
        schedule: '* * * * *',
        description: 'Dispatch RSS feed fetching',
        trigger: enqueueDispatchRssFeeds,
      },
    ],
  },
  {
    schedulerId: 'dispatchRssFeedWebsubRequests',
    repeat: { pattern: '*/5 * * * *' },
    template: {
      name: RSS_FEEDS_WEBSUB_DISPATCH_JOB.name,
      data: {},
      opts: toSchedulerTemplateOptions({
        ...RSS_FEEDS_WEBSUB_DISPATCH_JOB.options,
        ordering: RSS_FEEDS_ORDERING.websub,
      }),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: 'dispatchRssFeedWebsubRequests',
        schedule: '*/5 * * * *',
        description: 'Request and renew WebSub subscriptions for RSS feeds',
        trigger: enqueueDispatchWebsubRequests,
      },
    ],
  },
])
