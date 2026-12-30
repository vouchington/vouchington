'use client'
import { getFormText } from '@/lib/form-data'
import { clientApi } from './instance'
import type { Workspace, Suite, Example, Page, HistoryItem, Detail, Curve } from '@/types/evals'
type ValidationKey = 'evals.missingCaseInput' | 'evals.missingSecondQuestion'

/** A check the browser fails a form with. `key` names the text to show; else `message` is it. */
export class EvalValidationError extends Error {
  key?: ValidationKey
  constructor(message: string, key?: ValidationKey) {
    super(message)
    this.key = key
  }
}

const root = '/api/v1/evals'
export const evals = {
  sets: (communityId?: string, before?: string) =>
    clientApi.get<Workspace>(root, { searchParams: { communityId, before } }),
  versions: (
    setId: string,
    query: { versionBefore: string } | { versionId: string },
    communityId?: string,
  ) => clientApi.get<Workspace>(root, { searchParams: { setId, ...query, communityId } }),
  create: (
    input:
      | { classifier: string; communityId?: string }
      | { graderKind: Exclude<Suite['grader_kind'], 'classifier'> },
  ) => clientApi.post<{ id: string }>(root, input),
  floor: (id: string, floor: number) => clientApi.patch(`${root}/${id}`, { floor }),
  archive: (id: string) => clientApi.delete(`${root}/${id}`),
  cases: (id: string, before?: string) =>
    clientApi.get<Page<Example>>(`${root}/${id}/cases`, { searchParams: { before } }),
  add: (
    id: string,
    data: FormData,
    pilotPromptVersionId?: string,
    grader: Suite['grader_kind'] = 'classifier',
  ) => {
    const source = getFormText(data, 'kind') ?? ''
    const value = (getFormText(data, 'source') ?? '').trim()
    if (grader !== 'classifier') {
      const text = (name: string) => getFormText(data, name)?.trim() ?? ''
      const expected = text('expected')
      const candidates = []
      if (source === 'custom') {
        for (let i = 0; data.has(`title${i}`); i++) {
          const title = text(`title${i}`)
          candidates.push({
            key: grader === 'story_post' ? `article_${i + 1}` : text(`key${i}`),
            title,
            body: grader === 'topics' ? title : text(`body${i}`),
          })
        }
      }
      return clientApi.post(`${root}/${id}/cases`, {
        priority: data.get('priority'),
        required: data.has('required'),
        candidates,
        source:
          source !== 'custom'
            ? { kind: source, id: value }
            : grader === 'story_post'
              ? { kind: source, title: value, publishedAt: text('publishedAt') }
              : { kind: source, title: '', body: value },
        expectedLabels:
          grader === 'story_post'
            ? []
            : grader === 'topics'
              ? expected.split(/[\s,]+/).filter(Boolean)
              : expected
                ? [
                    source === 'custom' || expected === 'none' || expected.includes(':')
                      ? expected
                      : `story:${expected}`,
                  ]
                : undefined,
      })
    }
    const firstKey = (getFormText(data, 'key0') ?? '').trim() || 'a'
    const first = (getFormText(data, 'rules') ?? '').trim()
    const second = (getFormText(data, 'second') ?? '').trim()
    if (!first || !value) {
      throw new EvalValidationError('missing case input', 'evals.missingCaseInput')
    }
    if (!second && data.has('match1')) {
      throw new EvalValidationError('missing second question', 'evals.missingSecondQuestion')
    }
    const rules = second
      ? [
          { key: firstKey, body: first },
          { key: firstKey === 'b' ? 'a' : 'b', body: second },
        ]
      : [{ key: firstKey, body: first }]
    return clientApi.post(`${root}/${id}/cases`, {
      ...(pilotPromptVersionId ? { pilotPromptVersionId } : {}),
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
