import '@/test-helpers/i18n/mock-json-messages'
import { ApiError } from '@vouchington/api-client'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  setAccess: vi.fn<VitestLooseMock>(),
  onError: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/households'), () => ({
  setHouseholdFinancialAccess: mocks.setAccess,
}))
vi.mock(import('@/lib/on-error'), () => ({
  default: mocks.onError,
  onSuccess: mocks.onSuccess,
}))

import { useState, type ComponentProps } from 'react'
import { HouseholdFinancialAccess } from '../household-financial-access'

function Harness(props: Omit<ComponentProps<typeof HouseholdFinancialAccess>, 'onChange'>) {
  const [granted, setGranted] = useState(props.granted)
  return (
    <HouseholdFinancialAccess
      {...props}
      granted={granted}
      onChange={setGranted}
    />
  )
}

describe('HouseholdFinancialAccess', () => {
  beforeEach(() => {
    mocks.setAccess.mockReset().mockResolvedValue(undefined)
    mocks.onError.mockClear()
    mocks.onSuccess.mockClear()
  })

  it.each([
    [false, 'Has not allowed access to their financial profile'],
    [true, 'Allows you to see and change their financial profile'],
  ])('tells the owner the state without offering a control (%s)', (granted, message) => {
    render(
      <Harness
        householdId='household-1'
        isOwner
        granted={granted}
      />,
    )
    expect(screen.getByText(message)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('lets the member allow and then remove access', async () => {
    render(
      <Harness
        householdId='household-1'
        isOwner={false}
        granted={false}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Allow access' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove access' }))
    await screen.findByRole('button', { name: 'Allow access' })
    expect(mocks.setAccess.mock.calls).toEqual([
      ['household-1', true],
      ['household-1', false],
    ])
  })

  it.each([true, false])(
    'retires the control when the membership has ended (granted: %s)',
    async granted => {
      mocks.setAccess.mockRejectedValueOnce(new ApiError('Membership not found', 404))
      render(
        <Harness
          householdId='household-1'
          isOwner={false}
          granted={granted}
        />,
      )
      fireEvent.click(
        screen.getByRole('button', { name: granted ? 'Remove access' : 'Allow access' }),
      )
      await waitFor(() =>
        expect(screen.getByText('This household membership is no longer active.')).toHaveFocus(),
      )
      expect(screen.queryByRole('button')).toBeNull()
      expect(mocks.onSuccess).not.toHaveBeenCalled()
    },
  )

  it('keeps the current state when the change fails', async () => {
    mocks.setAccess.mockRejectedValueOnce(new Error('offline'))
    render(
      <Harness
        householdId='household-1'
        isOwner={false}
        granted
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove access' }))
    await waitFor(() => expect(mocks.onError).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'Remove access' })).toBeEnabled()
    expect(mocks.onSuccess).not.toHaveBeenCalled()
  })
})
