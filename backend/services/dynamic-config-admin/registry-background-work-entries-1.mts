import {
  referralLinkCleanupConfig,
  referralLinkCleanupMaxValues,
} from '@services/user-referral-program-links/work-limits'
import { defineBoundedWorkNamespace } from './registry-bounded-work-entry.mts'
import { aiUsageWorkConfig, aiUsageWorkMaxValues } from '@services/ai-usage/work-limits'
import { crawlEmbedsWorkConfig, crawlEmbedsWorkMaxValues } from '@services/crawl-embeds/work-limits'
import {
  languageDetectionWorkConfig,
  languageDetectionWorkMaxValues,
} from '@services/language-detection/work-limits'
import {
  reportIntegrityWorkConfig,
  reportIntegrityWorkMaxValues,
} from '@services/report-integrity/work-limits'

export const backgroundWorkEntries1 = [
  defineBoundedWorkNamespace({
    namespace: 'referral-link-cleanup-work-config',
    config: referralLinkCleanupConfig,
    label: 'Referral link cleanup',
    maxValues: referralLinkCleanupMaxValues,
    descriptions: {
      batch_size: 'Maximum child referral links soft-deleted per cleanup statement.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'ai-usage-work-config',
    config: aiUsageWorkConfig,
    label: 'AI usage',
    maxValues: aiUsageWorkMaxValues,
    descriptions: {
      release_batch_size: 'Release batch size for ai usage processing.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'crawl-embeds-work-config',
    config: crawlEmbedsWorkConfig,
    label: 'Crawl Embeds',
    maxValues: crawlEmbedsWorkMaxValues,
    descriptions: {
      backfill_batch_size: 'Backfill batch size for crawl embeds processing.',
      backfill_max_rows_per_run: 'Maximum crawls read by one retained oEmbed backfill pass.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'language-detection-work-config',
    config: languageDetectionWorkConfig,
    label: 'Language Detection',
    maxValues: languageDetectionWorkMaxValues,
    descriptions: {
      backfill_batch_size: 'Backfill batch size for language detection processing.',
      backfill_max_rows_per_run:
        'Maximum language detection rows read by one retained backfill pass.',
      rss_import_batch_size: 'Imported RSS items whose language one queued job detects.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'report-integrity-work-config',
    config: reportIntegrityWorkConfig,
    label: 'Report Integrity',
    maxValues: reportIntegrityWorkMaxValues,
    descriptions: {
      backfill_batch_size: 'Backfill batch size for report integrity processing.',
    },
  }),
]
