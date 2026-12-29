import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { get, patch, post } from '@/test-helpers/lib/api/eval-requests'
import { makeAppeal, makeAppealsData } from '@/test-helpers/appeals-client-fixtures'
import { makeDispute, makeDisputesData } from '@/test-helpers/disputes-client-fixtures'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { AppealsClient } from '@/components/appeals/appeals-client'
import { DisputesClient } from '@/components/disputes/disputes-client'

vi.mock(import('@/lib/on-error/on-error'), () => ({ default: vi.fn<VitestLooseMock>() }))

describe('staff response drafts', () => {
  it.each(['appeal', 'dispute'])('guards a closed %s until its response is saved', async kind => {
    const response = (public_response: string) =>
      kind === 'appeal'
        ? { appeal: makeAppeal({ public_response }) }
        : { dispute: makeDispute({ public_response }) }
    get.mockResolvedValue(response('Original'))
    renderWithSiteLink(
      kind === 'appeal' ? (
        <AppealsClient
          viewerTier='staff'
          viewerRole='administrator'
          data={makeAppealsData()}
        />
      ) : (
        <DisputesClient
          viewerTier='staff'
          data={makeDisputesData()}
        />
      ),
    )
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    open()
    const field = await screen.findByDisplayValue('Original')
    expect(asksThenStays()).toBe(false)
    fireEvent.change(field, { target: { value: 'Edited' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(asksThenStays()).toBe(true)
    open()
    const restored = await screen.findByDisplayValue('Edited')
    fireEvent.change(restored, { target: { value: '' } })
    expect(asksThenStays()).toBe(false)
    fireEvent.change(restored, { target: { value: 'Edited' } })
    expect(asksThenStays()).toBe(true)
    patch.mockResolvedValueOnce(response('Edited'))
    post.mockRejectedValueOnce(new Error('Approval failed'))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /approve/i }))
    })
    expect(asksThenStays()).toBe(false)
  })
})
