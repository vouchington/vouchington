import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions/openrouter'
import type { PriceBand, PriceTable } from '@vouchington/ai/providers'
import type { ModelProvider } from './types.mts'

/**
 * Sources, both read from the raw published tables (not a rendered page summary, which is
 * unreliable for numeric tables) on 2026-10-07:
 *
 * - Anthropic: https://platform.claude.com/docs/en/about-claude/pricing (the Model pricing table).
 *   Claude Haiku 5.5 is priced by prompt length: a prompt over 100,000 tokens (uncached input,
 *   cache writes and cache reads together) pays the higher input, cache and output prices.
 * - OpenAI: https://platform.openai.com/docs/pricing (the Standard, Flex and Fast tables, each with
 *   a short-context and a long-context group). The long-context group applies above 272K input
 *   tokens. Cache writes are billed only for explicit cache breakpoints, which no agent sets. OpenAI
 *   reports one cache-write count with no retention split, so it is kept in the 5-minute dimension.
 *
 * The price tier a response is billed at is the service tier the provider reports it served:
 * Anthropic `standard`; OpenAI `default` (Standard) and `flex`. Batch calls use half the standard rates.
 * https://platform.claude.com/docs/en/build-with-claude/batch-processing
 * https://developers.openai.com/api/docs/guides/batch
 */
const ANY_PROMPT = Number.POSITIVE_INFINITY

function batchRates(bands: readonly PriceBand[]): PriceBand[] {
  return bands.map(({ maxPromptTokens, rates }) => ({
    maxPromptTokens,
    rates: {
      input: rates.input / 2,
      output: rates.output / 2,
      cacheRead: rates.cacheRead / 2,
      cacheWrite5m: rates.cacheWrite5m === null ? null : rates.cacheWrite5m / 2,
      cacheWrite1h: rates.cacheWrite1h === null ? null : rates.cacheWrite1h / 2,
    },
  }))
}

const haikuStandard = [
  {
    maxPromptTokens: 100_000,
    rates: {
      input: 100_000,
      cacheWrite5m: 125_000,
      cacheWrite1h: 200_000,
      cacheRead: 10_000,
      output: 500_000,
    },
  },
  {
    maxPromptTokens: ANY_PROMPT,
    rates: {
      input: 500_000,
      cacheWrite5m: 625_000,
      cacheWrite1h: 1_000_000,
      cacheRead: 50_000,
      output: 2_500_000,
    },
  },
] as const

const lunaStandard = [
  {
    maxPromptTokens: 272_000,
    rates: {
      input: 100_000,
      cacheRead: 10_000,
      cacheWrite5m: 125_000,
      cacheWrite1h: null,
      output: 500_000,
    },
  },
  {
    maxPromptTokens: ANY_PROMPT,
    rates: {
      input: 200_000,
      cacheRead: 20_000,
      cacheWrite5m: 250_000,
      cacheWrite1h: null,
      output: 750_000,
    },
  },
] as const

export const MODEL_PRICES = {
  // https://cloud.google.com/model-garden/pricing (2026-12-12), non-global Vertex US.
  gemini: {
    // https://aistudio.google.com/docs/pricing — Decisions bills shared input once.
    [GEMINI_DECISION_MODEL]: {
      'gemini-api': [
        {
          maxPromptTokens: ANY_PROMPT,
          rates: {
            input: 100_000,
            cacheRead: 100_000,
            cacheWrite5m: null,
            cacheWrite1h: null,
            output: 0,
          },
        },
      ],
    },
    // Only models with a standard row
    // can run on Vertex US. https://ai.google.dev/gemini-api/docs/pricing (2026-12-12)
    'gemini-3.1-pro-preview': {
      'gemini-api': [
        {
          maxPromptTokens: 200_000,
          rates: {
            input: 2_000_000,
            cacheRead: 200_000,
            cacheWrite5m: null,
            cacheWrite1h: null,
            output: 12_000_000,
          },
        },
        {
          maxPromptTokens: ANY_PROMPT,
          rates: {
            input: 4_000_000,
            cacheRead: 400_000,
            cacheWrite5m: null,
            cacheWrite1h: null,
            output: 18_000_000,
          },
        },
      ],
    },
    'gemini-3.5-flash': {
      'gemini-api': [
        {
          maxPromptTokens: ANY_PROMPT,
          rates: {
            input: 1_500_000,
            cacheRead: 150_000,
            cacheWrite5m: null,
            cacheWrite1h: null,
            output: 9_000_000,
          },
        },
      ],
      standard: [
        {
          maxPromptTokens: ANY_PROMPT,
          rates: {
            input: 1_650_000,
            cacheRead: 165_000,
            cacheWrite5m: null,
            cacheWrite1h: null,
            output: 9_900_000,
          },
        },
      ],
      batch: [
        {
          maxPromptTokens: ANY_PROMPT,
          rates: {
            input: 825_000,
            cacheRead: 82_500,
            cacheWrite5m: null,
            cacheWrite1h: null,
            output: 4_950_000,
          },
        },
      ],
    },
  },
  anthropic: {
    'claude-haiku-5-5': {
      standard: haikuStandard,
      batch: batchRates(haikuStandard),
    },
  },
  openai: {
    'gpt-6-luna': {
      default: lunaStandard,
      batch: batchRates(lunaStandard),
      flex: [
        {
          maxPromptTokens: 272_000,
          rates: {
            input: 50_000,
            cacheRead: 5_000,
            cacheWrite5m: 62_500,
            cacheWrite1h: null,
            output: 250_000,
          },
        },
        {
          maxPromptTokens: ANY_PROMPT,
          rates: {
            input: 100_000,
            cacheRead: 10_000,
            cacheWrite5m: 125_000,
            cacheWrite1h: null,
            output: 375_000,
          },
        },
      ],
    },
  },
} as const satisfies Readonly<Record<ModelProvider, PriceTable[string]>>
