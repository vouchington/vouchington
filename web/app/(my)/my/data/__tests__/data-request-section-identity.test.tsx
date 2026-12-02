import {
  createFutureExpiresAt,
  createJsonResponse,
  installDataRequestDoubles,
  resetDataRequestDoubles,
} from '@/test-helpers/app/my/data-request-section.mock-support'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataRequestSection } from '../data-request-section'

describe('DataRequestSection account changes', () => {
  beforeEach(() => installDataRequestDoubles())
  afterEach(() => resetDataRequestDoubles())

  it('replaces the previous account download with the next account server state immediately', async () => {
    const { rerender } = render(
      <DataRequestSection
        userId='old-user'
        initialRequest={{
          id: 'old-export',
          status: 'ready',
          created_at: '2026-01-01T00:00:00.000Z',
          expires_at: createFutureExpiresAt(),
          download_url: 'https://example.com/old-export.zip',
        }}
      />,
    )
    await screen.findByRole('link', { name: 'Download export' })

    rerender(
      <DataRequestSection
        userId='next-user'
        initialRequest={null}
      />,
    )

    expect(screen.queryByRole('link', { name: 'Download export' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Request Data Export' })).toBeEnabled()
  })

  it('ignores an in-flight POST from an old account after switching accounts', async () => {
    const oldPost = Promise.withResolvers<Response>()
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockReturnValueOnce(oldPost.promise))
    const { rerender } = render(
      <DataRequestSection
        userId='old-user'
        initialRequest={null}
      />,
    )
    screen.getByRole('button', { name: 'Request Data Export' }).click()

    rerender(
      <DataRequestSection
        userId='next-user'
        initialRequest={null}
      />,
    )

    await act(async () => {
      oldPost.resolve(
        createJsonResponse(201, {
          id: 'old-export',
          status: 'pending',
          created_at: '2026-01-01T00:00:00.000Z',
          expires_at: null,
        }),
      )
      await oldPost.promise
    })

    expect(
      screen.queryByText('Your export is being prepared. This may take a few minutes.'),
    ).toBeNull()
    expect(screen.getByRole('button', { name: 'Request Data Export' })).toBeEnabled()
  })
})
