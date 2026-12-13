import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PersonalEvals } from '../personal-evals'

const { get, put, post, remove } = vi.hoisted(() => ({
  get: vi.fn<VitestLooseMock>(),
  put: vi.fn<VitestLooseMock>(),
  post: vi.fn<VitestLooseMock>(),
  remove: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({
      clientApi: { get, put, post, delete: remove },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)

const path = '/api/v1/communities/books/personal-evals'
const options = {
  keys: [{ provider: 'gemini', id: 'credential', last_four: '1234' }],
  models: { gemini: 'gemini-3.5-flash' },
  sets: [{ id: 'suite-aaaaaaaaaaaa', production: 'gpt-6-luna' }],
  next_cursor: 'cursor',
}
async function click(name: string) {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
}
describe('Personal evals', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    get.mockResolvedValue(options)
  })
  it('warns about a different model and keeps suite identity after paging', async () => {
    get.mockResolvedValueOnce(options).mockResolvedValueOnce({
      ...options,
      sets: [{ id: 'suite-bbbbbbbbbbbb', production: 'gpt-6-luna' }],
      next_cursor: null,
    })
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    expect(
      await screen.findByText('This run uses gemini-3.5-flash. Production uses gpt-6-luna.'),
    ).toBeVisible()
    await click('Older suites')
    await click('Run suite bbbbbbbbbbbb')
    expect(await screen.findByText('Eval queued.')).toBeVisible()
    expect(post).toHaveBeenCalledWith(path, { set_id: 'suite-bbbbbbbbbbbb', key_id: 'credential' })
  })
  it('clears credentials, creates a custom case and revokes the selected key', async () => {
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    const input = await screen.findByLabelText('API key')
    await waitFor(() => expect(input).toBeEnabled())
    fireEvent.change(input, { target: { value: 'test-credential' } })
    await click('Save key')
    expect(await screen.findByText('Key verified and saved.')).toBeVisible()
    expect(input).toHaveValue('')
    expect(put).toHaveBeenCalledWith(path, { provider: 'anthropic', api_key: 'test-credential' })
    fireEvent.change(screen.getByLabelText('Rule to test'), { target: { value: 'Mentions dogs' } })
    fireEvent.change(screen.getByLabelText('Sample text'), { target: { value: 'A cat' } })
    await click('Create a shared community suite')
    expect(await screen.findByText('Suite created. Choose a key to run it.')).toBeVisible()
    expect(post).toHaveBeenCalledWith(`${path}/suites`, {
      rule: 'Mentions dogs',
      text: 'A cat',
      matches: false,
    })
    await click('Remove key')
    await waitFor(() => expect(remove).toHaveBeenCalledWith(`${path}/credential`))
  })
  it('never displays raw credential or page errors', async () => {
    get.mockRejectedValueOnce(new Error('sensitive'))
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    expect(await screen.findByText(/Couldn’t complete/)).toBeVisible()
    await click('Personal eval keys')
    get.mockRejectedValueOnce(new Error('sensitive'))
    await click('Latest suites')
    expect(await screen.findByText(/Couldn’t complete/)).toBeVisible()
    expect(screen.queryByText('sensitive')).toBeNull()
  })
})
