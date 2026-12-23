import { describe, it, expect, vi } from 'vitest'
import { personalEvals } from './personal-evals'
const { get, put, post, remove } = vi.hoisted(() => ({
  get: vi.fn<VitestLooseMock>(),
  put: vi.fn<VitestLooseMock>(),
  post: vi.fn<VitestLooseMock>(),
  remove: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('./instance'),
  () =>
    ({
      clientApi: { get, put, post, delete: remove },
    }) as unknown as typeof import('./instance'),
)

const path = '/api/v1/communities/books/personal-evals'

describe('personal eval client', () => {
  it('keeps the credential in the save body and uses opaque identifiers thereafter', async () => {
    const api = personalEvals('books')
    await api.save('anthropic', 'test-credential')
    expect(put).toHaveBeenCalledWith(path, { provider: 'anthropic', api_key: 'test-credential' })
    await api.create('Mentions dogs', 'A cat', false, 'approve')
    expect(post).toHaveBeenCalledWith(`${path}/suites`, {
      rule: 'Mentions dogs',
      text: 'A cat',
      matches: false,
      automod_action: 'approve',
    })
    await api.load('cursor')
    expect(get).toHaveBeenCalledWith(path, { searchParams: { before: 'cursor' } })
    await api.run('suite', 'credential')
    expect(post).toHaveBeenCalledWith(path, { set_id: 'suite', key_id: 'credential' })
    await api.remove('credential')
    expect(remove).toHaveBeenCalledWith('/api/v1/my/eval-provider-keys/credential')
  })
})
