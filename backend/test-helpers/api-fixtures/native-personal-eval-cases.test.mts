import { describe, expect, it } from 'vitest'
import { personalEvalCases } from './native-personal-eval-cases.mts'

const sample = (name: string) =>
  personalEvalCases.find(entry => entry.id === `native.personal-evals.${name}`)!

describe('native personal evaluations', () => {
  it('keeps the sample provider credential out of every response and identifies its owner controls', () => {
    const saved = sample('save-key')
    const key = {
      id: '00000000-0000-7000-8000-000000009101',
      provider: 'openai',
      last_four: 'demo',
    }
    expect(saved.body).toEqual({ key })
    expect(sample('my-keys').body).toEqual({ results: [key] })
    expect(sample('remove-key').path).toBe(`/api/v1/my/eval-provider-keys/${key.id}`)
    expect(sample('options').body).toMatchObject({ keys: [key] })
    const credential = (saved.requestBody as { api_key: string }).api_key
    expect(credential.slice(-4)).toBe(key.last_four)
    for (const { body } of personalEvalCases) {
      expect(JSON.stringify(body)).not.toContain(credential)
    }
  })

  it('distinguishes runnable cases from skipped cases and redacts a deleted source', () => {
    expect(sample('cases').body).toMatchObject({
      results: [
        { skip_reason: null },
        { skip_reason: 'rule_action_changed' },
        {
          skip_reason: 'source_deleted',
          input_snapshot: { title: '[source deleted]', body: '[source deleted]' },
          candidate_snapshot: [],
        },
      ],
    })
  })

  it('connects suite creation, the next page, run admission and visible history', () => {
    const { id } = sample('create-suite').body as { id: string }
    const run = sample('run')
    expect(run.requestBody).toEqual({ set_id: id, key_id: '00000000-0000-7000-8000-000000009101' })
    expect(sample('options').body).toMatchObject({
      sets: [{ id, source_visibilities: ['custom'] }],
      next_cursor: id,
      runs: [{ ...(run.body as { id: string }), set_id: id, status: 'completed', passed: 1 }],
    })
    const older = sample('older')
    expect(older.query).toEqual({ before: id })
    expect(older.body).toMatchObject({
      sets: [{ id: expect.not.stringMatching(id), preview: null }],
      next_cursor: null,
    })
  })
})
