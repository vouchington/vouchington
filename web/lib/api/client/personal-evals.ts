'use client'

import { clientApi } from './instance'

export type PersonalOptions = {
  next_cursor: string | null
  keys: { id: string; provider: string; last_four: string }[]
  models: Record<string, string>
  sets: { id: string; production: string }[]
}
export function personalEvals(slug: string) {
  const path = `/api/v1/communities/${encodeURIComponent(slug)}/personal-evals`
  return {
    create: (rule: string, text: string, matches: boolean) =>
      clientApi.post(`${path}/suites`, { rule, text, matches }),
    load: (before?: string) =>
      clientApi.get<PersonalOptions>(path, { searchParams: before ? { before } : {} }),
    save: (provider: string, key: string) => clientApi.put(path, { provider, api_key: key }),
    remove: (id: string) => clientApi.delete(`${path}/${encodeURIComponent(id)}`),
    run: (set: string, key: string) => clientApi.post(path, { set_id: set, key_id: key }),
  }
}
