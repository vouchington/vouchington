'use client'

import { clientApi } from './instance'
import type { CommunityAutomodActionSetting } from '@/types/api-responses'

export type PersonalOptions = {
  next_cursor: string | null
  keys: { id: string; provider: string; last_four: string }[]
  models: Record<string, string>
  runs: {
    id: string
    classifier_slug: string
    created_at: string
    set_id: string
    model: string
    status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
    passed: number
    failed: number
    errors: number
  }[]
  sets: {
    provider: string
    source_visibilities: string[]
    classifier_slug: string
    created_at: string
    preview: string | null
    id: string
    production: string
  }[]
}
export function servesPrompt(key: string, provider?: string | null) {
  return provider === 'openai' || provider === 'gemini'
    ? key === provider || key === 'openrouter'
    : provider === 'typesafe' && key === 'openrouter'
}

export function setsForKey(sets: PersonalOptions['sets'], key: string) {
  return sets.filter(set => servesPrompt(key, set.provider))
}

export function personalEvals(slug: string) {
  return {
    create: (
      rule: string,
      text: string,
      matches: boolean,
      automodAction: CommunityAutomodActionSetting,
    ) =>
      clientApi.post<{ id: string }>(
        `/api/v1/communities/${encodeURIComponent(slug)}/personal-evals/suites`,
        {
          rule,
          text,
          matches,
          automod_action: automodAction,
        },
      ),
    load: (before?: string) =>
      clientApi.get<PersonalOptions>(
        `/api/v1/communities/${encodeURIComponent(slug)}/personal-evals`,
        { searchParams: before ? { before } : {} },
      ),
    save: (provider: string, key: string) =>
      clientApi.put(`/api/v1/communities/${encodeURIComponent(slug)}/personal-evals`, {
        provider,
        api_key: key,
      }),
    remove: removeEvalKey,
    run: (set: string, key: string) =>
      clientApi.post<{ id: string }>(
        `/api/v1/communities/${encodeURIComponent(slug)}/personal-evals`,
        { set_id: set, key_id: key },
      ),
  }
}

export function removeEvalKey(id: string) {
  return clientApi.delete(`/api/v1/my/eval-provider-keys/${encodeURIComponent(id)}`)
}
