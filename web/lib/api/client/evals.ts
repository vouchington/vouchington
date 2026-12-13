'use client'
import { getFormText } from '@/lib/form-data'
import { clientApi } from './instance'
import type { Workspace, Example, Page, HistoryItem, Detail, Curve } from '@/types/evals'
export class EvalValidationError extends Error {}

const root = '/api/v1/evals'
export const evals = {
  sets: (communityId?: string, before?: string) =>
    clientApi.get<Workspace>(root, { searchParams: { communityId, before } }),
  create: (classifier: string, communityId?: string) =>
    clientApi.post<{ id: string }>(root, { classifier, communityId }),
  floor: (id: string, floor: number) => clientApi.patch(`${root}/${id}`, { floor }),
  archive: (id: string) => clientApi.delete(`${root}/${id}`),
  cases: (id: string, before?: string) =>
    clientApi.get<Page<Example>>(`${root}/${id}/cases`, { searchParams: { before } }),
  add: (id: string, data: FormData) => {
    const source = getFormText(data, 'kind') ?? ''
    const value = (getFormText(data, 'source') ?? '').trim()
    const firstKey = (getFormText(data, 'key0') ?? '').trim() || 'a'
    const first = (getFormText(data, 'rules') ?? '').trim()
    const second = (getFormText(data, 'second') ?? '').trim()
    if (!first || !value) throw new EvalValidationError('Enter a source and classifier question.')
    if (!second && data.has('match1'))
      throw new EvalValidationError('Enter a second question for the second match.')
    const rules = second
      ? [
          { key: firstKey, body: first },
          { key: firstKey === 'b' ? 'a' : 'b', body: second },
        ]
      : [{ key: firstKey, body: first }]
    return clientApi.post(`${root}/${id}/cases`, {
      source:
        source === 'custom'
          ? { kind: source, title: '', body: value }
          : { kind: source, id: value },
      priority: data.get('priority'),
      required: data.has('required'),
      expectedLabels: rules.flatMap((rule, i) => (data.has(`match${i}`) ? [rule.key] : [])),
      candidates: rules.map(({ key, body }) => ({ key, title: '', body })),
    })
  },
  edit: (id: string, caseId: string, data: FormData) =>
    clientApi.patch(`${root}/${id}/cases/${caseId}`, {
      priority: data.get('priority'),
      required: data.has('required'),
    }),
  remove: (id: string, caseId: string) => clientApi.delete(`${root}/${id}/cases/${caseId}`),
  history: (id: string, before?: string) =>
    clientApi.get<Page<HistoryItem>>(`${root}/${id}/runs`, { searchParams: { before } }),
  start: (id: string, promptVersionIds: string[], pilotCaseId?: string, byoKeyId?: string) =>
    clientApi.post(`${root}/${id}/runs`, { promptVersionIds, pilotCaseId, byoKeyId }),
  detail: (id: string, run: string) => clientApi.get<Detail>(`${root}/${id}/runs/${run}`),
  curve: (id: string, run: string, prompt: string) =>
    clientApi.get<Curve>(`${root}/${id}/runs/${run}/${prompt}/thresholds`),
  apply: (id: string, run: string, prompt: string, candidateId: string) =>
    clientApi.post(`${root}/${id}/runs/${run}/${prompt}/thresholds`, { candidateId }),
  promote: (id: string, run: string, prompt: string) =>
    clientApi.post(`${root}/${id}/runs/${run}/${prompt}/promote`, {}),
}

export function saveEvalKey(id: string, provider: string, key: string) {
  return clientApi.put(`/api/v1/communities/${id}/personal-evals`, { provider, api_key: key })
}
export function removeEvalKey(keyId: string) {
  return clientApi.delete(`/api/v1/my/eval-provider-keys/${keyId}`)
}
export function personalSuite(id: string, text: string, rule: string, matches: boolean) {
  return clientApi.post<{ id: string }>(`/api/v1/communities/${id}/personal-evals/suites`, {
    text,
    rule,
    matches,
  })
}
