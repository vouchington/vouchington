import { beginTransaction } from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import { collectPlanNodes } from '@vouchington/explain-plan'
import { results, repeatedResults } from '../capture-results.mts'
import { assertMaxProcessedRows } from '../plan-max-processed-rows.mts'
import { planRoot, sharedBuffers } from '../plan-work.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { getRssFeedItemFeedIds } from '../run-services.mts'
import { getExplainPlanCacheModes, runAndCapture } from '../run-support.mts'
import { seedTopicOnlyProxy } from '../seed-data/rss-feed-sparse-follows.mts'

export async function runTopicOnlyProxyPage(
  sparseViewer: PrivateUser,
  sourceIds: readonly string[],
): Promise<void> {
  await using transaction = await beginTransaction()
  await seedTopicOnlyProxy(transaction)
  const scenarioId = 'rss-feed-item-feed-topic-only-proxy'
  // Six deliveries each read the item twice and touch four source rows.
  const expectations = [
    { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 2 * sourceIds.length },
    { kind: 'maxProcessedRows', relation: 'rss_feed_item_sources', max: 4 * sourceIds.length },
  ] as const
  registerScenarioContract(scenarioId, {
    expectations,
    crossPartition: {
      rss_feed_items: 'The quiet source can match items anywhere within the week.',
    },
  })
  await runAndCapture(
    scenarioId,
    async () => {
      const page = await getRssFeedItemFeedIds(
        sparseViewer,
        { feed_type: 'follow_rss_feeds', limit: 25 },
        new Date(),
        { query: transaction },
      )
      if (
        page.results.length !== sourceIds.length ||
        page.results.some((item, index) => item.id !== sourceIds[index]) ||
        page.page_info.has_next_page
      )
        throw new Error('A topic-only proxy must preserve the complete ordered source page')
    },
    undefined,
    undefined,
    { transaction },
  )
  // Shape checks are advisory. Enforce actual work on both passes (339 blocks measured).
  for (const pass of [results, repeatedResults]) {
    const captures = pass.filter(result => result.scenario_id === scenarioId)
    for (const mode of getExplainPlanCacheModes()) {
      const plan = captures.find(result => result.plan_cache_mode === mode)
      if (!plan) throw new Error(`Missing ${scenarioId} capture for ${mode}`)
      const nodes = collectPlanNodes(plan.plan)
      for (const bound of expectations) assertMaxProcessedRows(plan, nodes, bound)
      const blocks = sharedBuffers(planRoot(plan))
      if (blocks > 400)
        throw new Error(
          `${scenarioId} ${plan.name} used ${blocks} shared blocks, expected at most 400`,
        )
    }
  }
}
