/**
 * Per-workload OpenAI retry budgets (#8155).
 *
 * `create-response.mts` disables SDK-internal retries and interprets `maxRetries` as an
 * application-owned budget. Only the positively known-unbilled flex `resource_unavailable` 429
 * may consume that budget; an ambiguous potentially billed failure stops this request-level
 * retry loop. Once this budget is spent (or flex
 * capacity is reported as a streamed failure) a flex request is resent once on the default tier
 * outside the budget (`@modules/openai-utils/flex-fallback`).
 */

interface RetryPolicy {
  maxRetries: number
  rationale: string
}

/** Requests dispatched through a glide-mq queue worker, which also retries the whole job. */
export const QUEUED_BACKGROUND_RETRY_POLICY: RetryPolicy = {
  maxRetries: 2,
  rationale:
    'Dispatched through glide-mq, which also retries the whole job; the application-owned free-capacity retry budget is set explicitly to the former SDK default.',
}
