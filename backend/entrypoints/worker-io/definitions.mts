import type { ScheduleDefinition } from '@vouchington/worker-runtime'

export const SCHEDULE_DEFINITIONS: ScheduleDefinition[] = [
  {
    queueName: 'community-ban-reconciliation',
    load: () =>
      import('@queues/community-ban-reconciliation/enqueues/schedules').then(
        module => module.upsertSchedules,
      ),
  },
  {
    queueName: 'background',
    load: async () => {
      const [background, ...domains] = await Promise.all([
        import('@queues/background/enqueues/schedules').then(
          module => module.upsertBackgroundSchedules,
        ),
        import('@queues/ses-inbound/enqueues/schedules'),
        import('@queues/openai-moderation/enqueues/schedules'),
        import('@queues/story-post-related-url-projections/enqueues/schedules'),
        import('@queues/vote-aggregation/enqueues/schedules'),
        import('@queues/entity-listeners/enqueues/schedules'),
        import('@queues/account-lifecycle/enqueues/schedules'),
        import('@queues/oauth-authorization-exchange/enqueues/schedules'),
        import('@queues/notifications/enqueues/schedules'),
        import('@queues/activitypub/enqueues/schedules'),
        import('@queues/rss-feeds/enqueues/schedules'),
        import('@queues/urls-domains-blacklist/enqueues/schedules'),
        import('@queues/sitemaps/enqueues/schedules'),
        import('@queues/email-digests/enqueues/schedules'),
        import('@queues/user-rss-feed-imports/enqueues/schedules'),
        import('@queues/background/enqueues/hostname-blocking-schedules'),
        import('@queues/background/enqueues/topic-merge-schedules'),
        import('@queues/background/enqueues/evals-schedules'),
      ])
      return async () => {
        await background(domains.map(domain => domain.scheduledJobManifest))
      }
    },
  },
  {
    queueName: 'emails',
    load: () => import('@queues/emails/enqueues/schedules').then(module => module.upsertSchedules),
  },
  {
    queueName: 'crawl_embeds',
    load: () =>
      import('@queues/crawl-embeds/enqueues/schedules').then(module => module.upsertSchedules),
  },
  {
    queueName: 'find-your-friends',
    load: () =>
      import('@queues/find-your-friends/enqueues/schedules').then(module => module.upsertSchedules),
  },
  {
    queueName: 'rss-feed-maintenance',
    load: () =>
      import('@queues/rss-feed-maintenance/enqueues/schedules').then(
        module => module.upsertSchedules,
      ),
  },
  {
    queueName: 'psql',
    load: () => import('@queues/psql/enqueues/schedules').then(module => module.upsertSchedules),
  },
  {
    queueName: 'bloom-filters',
    load: () =>
      import('@queues/bloom-filters/enqueues/schedules').then(module => module.upsertSchedules),
  },
  {
    queueName: 'eval-retention',
    load: () =>
      import('@queues/eval-retention/enqueues/schedules').then(module => module.upsertSchedules),
  },
  {
    queueName: 'hacker-news',
    load: () =>
      import('@queues/hacker-news/enqueues/schedules').then(module => module.upsertSchedules),
  },
  {
    queueName: 'hacker-news-flags',
    load: () =>
      import('@queues/hacker-news-flags/enqueues/schedules').then(module => module.upsertSchedules),
  },
  {
    queueName: 'memberships',
    load: () =>
      import('@queues/memberships/enqueues/schedules').then(module => module.upsertSchedules),
  },
]
