/** Compact monthly totals outlive the raw per-call usage rows they summarize. */
export const AI_USAGE_GROWTH_POLICIES = [
  [
    'ai_usage_community_monthly_rollups',
    'One compact cost total per live community and month survives raw usage expiry; community deletion cascades it.',
  ],
  [
    'ai_usage_global_monthly_rollups',
    'One compact total per month preserves cost facts for calls with and without a community after raw usage expiry.',
  ],
] as const

export const CLASSIFIER_GROWTH_POLICIES = [
  [
    'community_classifier_slots',
    'One current allocation per community. Release or takeover removes it, and purging the community or user cascades to the allocation.',
  ],
  [
    'community_agent_prompt_slot_counts',
    'At most one current-state count row per creator; rows grow with creators who have allocated prompts, remain after deallocation, and are deleted by the deferred trigger when the live user is hard-deleted. Primary-key reads stay creator-scoped.',
  ],
  [
    'classifier_run_request_matches',
    'One match per request and rule, replaced on replay and deleted by cascade when either parent retires.',
  ],
  [
    'classifier_run_requests',
    'Minimal request identity survives run payload retirement for pending recovery and exact deduplication while its real subject exists; bounded cleanup removes requests whose subject is gone before retained identity roots retire.',
  ],
] as const
