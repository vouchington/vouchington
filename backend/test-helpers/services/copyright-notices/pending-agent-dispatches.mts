import { COPYRIGHT_AGENT_DISPATCH_STAGES } from '../../../queues/ai-agents/enqueues/copyright-agent-dispatch-stages.mts'
import {
  getPendingCopyrightAgentDispatches,
  type CopyrightAgentDispatch,
} from '../../../services/copyright-notices/reconcile-agent-dispatches.mts'

/** Pending dispatches for one owned email intake or submission. */
export async function readTestPendingCopyrightAgentDispatches(
  id: string,
): Promise<CopyrightAgentDispatch[]> {
  const pages = await Promise.all(
    COPYRIGHT_AGENT_DISPATCH_STAGES.map(kind =>
      getPendingCopyrightAgentDispatches({ ids: [id], kind, limit: 1 }),
    ),
  )
  return pages.flatMap(page => page.results)
}
