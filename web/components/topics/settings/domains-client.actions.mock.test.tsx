import { baseManageSourceInitialData } from '@/test-helpers/components/topics/settings-client.actions.mock-support'
import { createNextLinkMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { expectInputEnterSubmits } from '@/test-helpers/form-keyboard'
import { DomainsClient } from './domains-client'
import { updateTopic } from '@/lib/api/client/topics'

vi.mock(import('next/link'), () => createNextLinkMock())

const mockUpdateTopic = vi.mocked(updateTopic)

describe('DomainsClient — keyboard submit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUpdateTopic.mockResolvedValue({
      topic: { hostname_id: 'hn-1', hostname: { id: 'hn-1', hostname: 'example.com' } },
    } as unknown as Awaited<ReturnType<typeof updateTopic>>)
  })

  it('Enter on the primary hostname input submits via updateTopic', async () => {
    render(
      <DomainsClient
        id='topic-1'
        initialData={baseManageSourceInitialData}
      />,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Domains' })).toBeInTheDocument()

    const input = screen.getByLabelText('Primary domain') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'example.com' } })

    await act(async () => {
      await expectInputEnterSubmits({ input, onSubmit: mockUpdateTopic })
    })

    expect(mockUpdateTopic).toHaveBeenCalledWith(
      'topic-1',
      expect.objectContaining({ hostname: 'example.com' }),
    )
  })
})
