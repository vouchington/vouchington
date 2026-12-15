-- AI usage ledger: per-call cost tracking for every LLM agent, not only community moderation.
CREATE TABLE IF NOT EXISTS ai_service_tiers (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  service_tier TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL
);
COMMENT ON TABLE ai_service_tiers IS 'Model provider service tier names (OpenAI flex/default, Anthropic standard/priority/batch) registered on first sight; each provider owns this open set and exact spelling.';
COMMENT ON COLUMN ai_service_tiers.id IS 'Stable identifier for this model provider service tier.';
COMMENT ON COLUMN ai_service_tiers.service_tier IS 'Exact provider value; never normalized.';
COMMENT ON COLUMN ai_service_tiers.created_at IS 'When this provider value was first observed.';

CREATE TABLE IF NOT EXISTS ai_usage_records (
  -- Foreign key added after classifier_prompt_versions is created in 0635.
  -- guardrails-disable-next-line uuid-must-be-key
  prompt_version_id UUID,
  resolved_model TEXT,
  CONSTRAINT chk_ai_usage_records__prompt_model CHECK (
    (prompt_version_id IS NULL AND resolved_model IS NULL)
    OR (prompt_version_id IS NOT NULL AND resolved_model IS NOT NULL AND btrim(resolved_model) <> '')
  ),
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  -- guardrails-disable-next-line uuid-must-be-key
  -- Nullable: agents running outside a community do not have a community scope.
  community_id UUID REFERENCES communities (id) ON DELETE SET NULL,
  -- guardrails-disable-next-line uuid-must-be-key
  post_id UUID REFERENCES posts (id) ON DELETE SET NULL,
  -- Set only for a classifier provider attempt; its foreign key to classifier_run_identities is added in
  -- 0736-00-00-classifier-runs.sql because that table is created later.
  -- guardrails-disable-next-line uuid-must-be-key
  classifier_run_identity_id UUID,
  agent_slug TEXT NOT NULL,
  model_provider ai_model_providers NOT NULL,
  provider_transport ai_provider_transports NOT NULL,
  model TEXT NOT NULL,
  service_tier_id UUID NOT NULL REFERENCES ai_service_tiers(id) ON DELETE RESTRICT,
  input_tokens INTEGER NOT NULL CHECK (input_tokens >= 0),
  cached_input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (cached_input_tokens >= 0),
  cache_write_5m_input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (cache_write_5m_input_tokens >= 0),
  cache_write_1h_input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (cache_write_1h_input_tokens >= 0),
  output_tokens INTEGER NOT NULL CHECK (output_tokens >= 0),
  reasoning_output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (reasoning_output_tokens >= 0),
  CHECK (cached_input_tokens + cache_write_5m_input_tokens + cache_write_1h_input_tokens <= input_tokens),
  CHECK (reasoning_output_tokens <= output_tokens),
  latency_milliseconds INTEGER CHECK (latency_milliseconds >= 0),
  pricing_status ai_usage_record_pricing_statuses NOT NULL CHECK (pricing_status IN ('priced', 'unpriced')),
  cost_microunits BIGINT,
  CHECK (cost_microunits BETWEEN 0 AND 9007199254740991),
  currency_code currency_codes REFERENCES currencies(code) ON DELETE RESTRICT,
  CHECK (
    (
      pricing_status = 'priced'
      AND cost_microunits IS NOT NULL
      AND currency_code IS NOT NULL
      AND currency_code = 'usd'
    )
    OR (
      pricing_status = 'unpriced'
      AND cost_microunits IS NULL
      AND currency_code IS NULL
    )
  ),
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) STORED
) PARTITION BY RANGE (id);
CREATE TABLE IF NOT EXISTS ai_usage_records__default PARTITION OF ai_usage_records DEFAULT;

-- Global uniqueness cannot be enforced on response_id inside the range-partitioned ledger because
-- PostgreSQL requires every unique constraint on a partitioned parent to include its partition
-- key. This non-partitioned map is the durable idempotency gate for provider-reported usage.
CREATE TABLE IF NOT EXISTS ai_usage_provider_response_keys (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  response_id TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  ai_usage_record_id UUID NOT NULL UNIQUE
    REFERENCES ai_usage_records (id) ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED,
  CHECK (response_id = TRIM(response_id) AND char_length(response_id) BETWEEN 1 AND 100)
);

-- Fold the rows deleted in each retention batch in the same statement.
CREATE TABLE IF NOT EXISTS ai_usage_community_monthly_rollups (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  community_id UUID NOT NULL REFERENCES communities (id) ON DELETE CASCADE,
  month_start_on DATE NOT NULL,
  request_count BIGINT NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  input_tokens BIGINT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens BIGINT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  unpriced_request_count BIGINT NOT NULL DEFAULT 0 CHECK (unpriced_request_count >= 0),
  cost_microunits BIGINT NOT NULL DEFAULT 0 CHECK (cost_microunits >= 0),
  currency_code currency_codes NOT NULL REFERENCES currencies(code) ON DELETE RESTRICT
    CHECK (currency_code = 'usd'),
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  UNIQUE (community_id, month_start_on)
);
COMMENT ON TABLE ai_usage_community_monthly_rollups IS 'All-time cost facts for live communities, folded atomically as raw rows retire.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.id IS 'Stable identifier of this community-month total.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.community_id IS 'Live community whose calls contributed to this month; removal follows community deletion.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.month_start_on IS 'UTC first day of the call month.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.request_count IS 'Count of folded provider calls.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.input_tokens IS 'Sum of folded input tokens.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.output_tokens IS 'Sum of folded output tokens.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.unpriced_request_count IS 'Count of folded calls without known pricing.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.cost_microunits IS 'Exact sum of priced USD costs in millionths of a dollar.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.currency_code IS 'USD denomination of this community-month cost; priced source calls are constrained to USD.';
COMMENT ON COLUMN ai_usage_community_monthly_rollups.created_at IS 'When this monthly total row was first created; the usage month is month_start_on.';
CREATE INDEX IF NOT EXISTS idx_ai_usage_community_monthly_rollups__currency_code
  ON ai_usage_community_monthly_rollups (currency_code);

CREATE TABLE IF NOT EXISTS ai_usage_global_monthly_rollups (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  month_start_on DATE NOT NULL UNIQUE,
  request_count BIGINT NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  input_tokens BIGINT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens BIGINT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  unpriced_request_count BIGINT NOT NULL DEFAULT 0 CHECK (unpriced_request_count >= 0),
  cost_microunits BIGINT NOT NULL DEFAULT 0 CHECK (cost_microunits >= 0),
  currency_code currency_codes NOT NULL REFERENCES currencies(code) ON DELETE RESTRICT
    CHECK (currency_code = 'usd'),
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL
);
COMMENT ON TABLE ai_usage_global_monthly_rollups IS 'All provider calls, including calls without a community, after per-call usage expires.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.id IS 'Stable identifier of this platform-month total.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.month_start_on IS 'UTC first day of the call month.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.request_count IS 'Count of folded provider calls.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.input_tokens IS 'Sum of folded input tokens.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.output_tokens IS 'Sum of folded output tokens.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.unpriced_request_count IS 'Count of folded calls without known pricing.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.cost_microunits IS 'Exact sum of priced USD costs in millionths of a dollar.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.currency_code IS 'USD denomination of this platform-month cost; priced source calls are constrained to USD.';
COMMENT ON COLUMN ai_usage_global_monthly_rollups.created_at IS 'When this monthly total row was first created; the usage month is month_start_on.';
CREATE INDEX IF NOT EXISTS idx_ai_usage_global_monthly_rollups__currency_code
  ON ai_usage_global_monthly_rollups (currency_code);

CREATE INDEX IF NOT EXISTS idx_ai_usage_records__community_id_id
  ON ai_usage_records (community_id, id DESC)
  WHERE community_id IS NOT NULL;

-- RI-usable index for the post_id FK
CREATE INDEX IF NOT EXISTS idx_ai_usage_records__post_id
  ON ai_usage_records (post_id)
  WHERE post_id IS NOT NULL;

-- RI-usable index for the classifier_run_identity_id FK, and the per-run usage join
CREATE INDEX IF NOT EXISTS idx_ai_usage_records__classifier_run_identity_id
  ON ai_usage_records (classifier_run_identity_id)
  WHERE classifier_run_identity_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_usage_records__currency_code
  ON ai_usage_records (currency_code)
  WHERE currency_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_usage_records__prompt_version_id
  ON ai_usage_records (prompt_version_id) WHERE prompt_version_id IS NOT NULL;
COMMENT ON COLUMN ai_usage_records.prompt_version_id IS 'Prompt revision used for this call, when generated from a versioned prompt.';
COMMENT ON COLUMN ai_usage_records.resolved_model IS 'Concrete priced model requested for this prompt revision at dispatch.';
COMMENT ON TABLE ai_usage_records IS 'Per-call LLM usage and cost. Bounded row retention folds deleted rows into the cost rollups and preserves usage with an unexpired response key.
Retention window: Configured raw usage window, at least 180 days. Usage with a response key in its 90-day replay window survives.
Retention owner: runDataRetentionCleanup.';
COMMENT ON TABLE ai_usage_provider_response_keys IS 'Global idempotency map from a provider response or decision id to its single partitioned ai_usage_records row.
Retention window: Keys protect records for 90 days from the key ID timestamp. Expired keys are removed when the corresponding usage row is deleted.
Retention owner: runDataRetentionCleanup.';

COMMENT ON COLUMN ai_usage_records.community_id IS 'The community the call is scoped to, if any; NULL for agents that run outside a community.';
COMMENT ON COLUMN ai_usage_records.post_id IS 'The post that was moderated; nullable if the post has been deleted or the call was not post-scoped.';
COMMENT ON COLUMN ai_usage_records.classifier_run_identity_id IS 'Retained classifier run identity whose provider attempt made this call; NULL for other agents.';
COMMENT ON COLUMN ai_usage_records.agent_slug IS 'The slug of the agent that made the LLM call (a moderator, or another agent workload identifier).';
COMMENT ON COLUMN ai_usage_records.model_provider IS 'The model provider that served the call.';
COMMENT ON COLUMN ai_usage_records.provider_transport IS 'How the call reached the provider: direct API, TypeSafe or personal OpenRouter Decisions.';
COMMENT ON COLUMN ai_usage_records.model IS 'The model actually served, from the response (e.g. gpt-6-luna-2026-10-01) — not necessarily the requested alias.';
COMMENT ON COLUMN ai_usage_records.service_tier_id IS 'Identifier of the service tier actually served (e.g. flex, default, standard), not necessarily the requested tier.';
COMMENT ON COLUMN ai_usage_records.input_tokens IS 'Number of input tokens billed for this call: every prompt token, including cached_input_tokens and the cache-write tokens.';
COMMENT ON COLUMN ai_usage_records.cached_input_tokens IS 'Of input_tokens, the number read from the prompt cache at the discounted cache-read rate.';
COMMENT ON COLUMN ai_usage_records.cache_write_5m_input_tokens IS 'Of input_tokens, the number written to the prompt cache at the default (5-minute) retention, billed at the cache-write rate.';
COMMENT ON COLUMN ai_usage_records.cache_write_1h_input_tokens IS 'Of input_tokens, the number written to the prompt cache with 1-hour retention, billed at the 1-hour cache-write rate.';
COMMENT ON COLUMN ai_usage_records.output_tokens IS 'Number of output tokens billed for this call, including any reasoning_output_tokens.';
COMMENT ON COLUMN ai_usage_records.reasoning_output_tokens IS 'Of output_tokens, the reasoning or thinking tokens when the provider reports them separately; otherwise 0.';
COMMENT ON COLUMN ai_usage_records.latency_milliseconds IS 'Milliseconds from the request leaving to the provider response body being read; NULL when the caller did not measure it.';
COMMENT ON COLUMN ai_usage_records.pricing_status IS 'Whether pricing was known when this usage record was written.';
COMMENT ON COLUMN ai_usage_records.cost_microunits IS 'Estimated cost in millionths of the major currency unit; NULL when unpriced.';
COMMENT ON COLUMN ai_usage_records.currency_code IS 'USD for a priced estimated cost; NULL when unpriced.';
COMMENT ON COLUMN ai_usage_provider_response_keys.response_id IS 'Unique provider response or decision id; it prevents duplicate ledger rows across UUIDv7 ledger partitions.';
COMMENT ON COLUMN ai_usage_provider_response_keys.ai_usage_record_id IS 'The one ai_usage_records row reserved for this provider response or decision id.';

CREATE INDEX IF NOT EXISTS idx_ai_usage_records__service_tier_id
  ON ai_usage_records (service_tier_id);
