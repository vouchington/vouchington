import {
  SPEND_CAP_MAX_VALUES,
  SPEND_CAP_MIN_VALUES,
  spendCapConfig,
} from '@services/ai-usage/spend-cap-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import { geminiTextConfig } from '@services/ai-usage/gemini-config'
import { evalConfig, evalLimits } from '@services/evals/config'
import { modelRoutingRegistryEntry } from './registry-model-routing-entry.mts'

export const aiUsageDynamicConfigRegistryEntries = [
  defineDynamicConfigNamespace({
    namespace: 'ai-spend-cap',
    label: 'AI Spend Cap',
    description: 'Daily all-agents AI spend ceiling, enforced on every billed provider call site.',
    config: spendCapConfig,
    access: { update_roles: ['developer'] },
    fields: {
      enabled: {
        description:
          'Enforce the best-effort daily spend cap using recorded priced usage. When false, spend is not capped.',
      },
      daily_cap_microunits: {
        description:
          'Maximum recorded priced AI provider cost across all agents per UTC day, in scale-six USD microunits (1,000,000 = $1). Calls are blocked only when the known total exceeds this value; unavailable or unpriced usage does not close the gate. While breached, marked ai_agents jobs park until UTC midnight while a limiter-independent coordinator rechecks every minute (other queued jobs are unaffected), and synchronous non-queue provider calls return 429. Raising the cap releases a breach. The daily total resets at UTC midnight.',
        minValue: SPEND_CAP_MIN_VALUES.daily_cap_microunits,
        maxValue: SPEND_CAP_MAX_VALUES.daily_cap_microunits,
        integer: true,
      },
    },
  }),
  defineDynamicConfigNamespace({
    namespace: 'gemini-text',
    label: 'Gemini text and classifiers',
    description:
      'Allow Gemini text calls, live classifier decisions and new batch submissions. While off, classifiers that use Gemini do not run. Embeddings and pending jobs are unaffected.',
    config: geminiTextConfig,
    access: { update_roles: ['developer'] },
    fields: {
      enabled: {
        description:
          'On by default. Turning it off stops Gemini text calls and live classifier decisions: classifiers do not run while it is off, and no other provider takes over. Restore previous AI Model Routing routes before disabling.',
      },
    },
  }),
  modelRoutingRegistryEntry,
  defineDynamicConfigNamespace({
    namespace: 'evals',
    label: 'Classifier evaluations',
    description: 'Control access to evaluation sets and the history retained for each set.',
    config: evalConfig,
    access: { update_roles: ['developer'] },
    fields: {
      global_enabled: {
        description:
          'Turn platform-wide evaluations on or off. Administrators in a session signed in with a second factor still control access.',
      },
      pilots_per_case: {
        description: 'Platform pilots per community case.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.pilots_per_case.maxValue,
      },
      full_runs_per_community: {
        description: 'Platform full runs shared by all sets in a community.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.full_runs_per_community.maxValue,
      },
      max_cases: {
        description: 'Maximum cases admitted per set. Lowering this leaves existing cases intact.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.max_cases.maxValue,
      },
      receipt_retention_days: {
        description:
          'Maximum job age in days before unresolved receipts close as unavailable with cancelled history.',
        integer: true,
        minValue: evalLimits.job_retention_days.maxValue,
        maxValue: evalLimits.receipt_retention_days.maxValue,
      },
      pilot_timeout_seconds: {
        description: 'Deadline in seconds for one synchronous Anthropic eval pilot.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.pilot_timeout_seconds.maxValue,
      },
      decisions_page_size: {
        description: 'Maximum synchronous Decisions calls per eval worker claim.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.decisions_page_size.maxValue,
      },
      job_retention_days: {
        description:
          'Days before cleanup of unfinished eval jobs. Outstanding paid receipts must reconcile first.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.job_retention_days.maxValue,
      },
      max_arms: {
        description: 'Maximum prompt versions per admin comparison.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.max_arms.maxValue,
      },
      max_attempts: {
        description: 'Maximum repetitions per case and arm.',
        integer: true,
        minValue: 3,
        maxValue: evalLimits.max_attempts.maxValue,
      },
      retirement_set_page_size: {
        description: 'Maximum eval sets considered per retirement scan page.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.retirement_set_page_size.maxValue,
      },
      retirement_child_page_size: {
        description:
          'Maximum attempt, verdict or frozen label rows deleted per eval retention job delivery.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.retirement_child_page_size.maxValue,
      },
      expiry_batch_size: {
        description: 'Maximum number of expired eval cases removed per daily sweep.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.expiry_batch_size.maxValue,
      },
      runs_per_set: {
        description:
          'Number of newest runs to keep per set. The periodic retention sweep retires older runs.',
        integer: true,
        minValue: 1,
        maxValue: evalLimits.runs_per_set.maxValue,
      },
    },
  }),
]
