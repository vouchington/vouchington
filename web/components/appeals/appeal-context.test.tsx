import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppealContext } from './appeal-context'
import { makeAppeal } from '@/test-helpers/appeals-client-fixtures'
import { toModerationAppealSummary } from '@/types/appeals'

describe('AppealContext', () => {
  it('renders the appellant and public target context from the summary', () => {
    render(
      <AppealContext
        appeal={toModerationAppealSummary(
          makeAppeal({
            target_context: {
              type: 'warning',
              id: 'warning-1',
              public_message: 'Please keep reviews factual.',
              created_at: '2026-01-01T00:00:00Z',
              community: null,
            },
            staff_context: {
              appellant: {
                id: 'user-1',
                username: 'member',
                verified_display_name: 'Member Name',
                profile_image_id: null,
                is_deleted: false,
              },
              original_decision: { internal_reason: 'Internal only.', actor: null },
            },
          }),
        )}
      />,
    )

    expect(screen.getByText('Member Name')).toBeInTheDocument()
    expect(screen.getByText('Please keep reviews factual.')).toBeInTheDocument()
    expect(screen.queryByText('Internal only.')).not.toBeInTheDocument()
  })

  it('labels a hidden appellant as anonymous', () => {
    render(
      <AppealContext
        appeal={toModerationAppealSummary(
          makeAppeal({
            appellant_user_id: null,
            staff_context: {
              appellant: null,
              original_decision: { internal_reason: null, actor: null },
            },
          }),
        )}
      />,
    )

    expect(screen.getByText('Anonymous')).toBeInTheDocument()
    expect(screen.queryByText('Deleted user')).not.toBeInTheDocument()
    expect(screen.queryByText('Unnamed user')).not.toBeInTheDocument()
  })

  it('labels an active appellant without a name as unnamed', () => {
    render(
      <AppealContext
        appeal={toModerationAppealSummary(
          makeAppeal({
            user_warning_id: null,
            target_context: null,
            staff_context: {
              appellant: {
                id: 'user-unnamed',
                username: null,
                verified_display_name: null,
                profile_image_id: null,
                is_deleted: false,
              },
              original_decision: { internal_reason: null, actor: null },
            },
          }),
        )}
      />,
    )

    expect(screen.getByText('Unnamed user')).toBeInTheDocument()
    expect(screen.queryByText('Deleted user')).not.toBeInTheDocument()
    expect(screen.queryByText('user-unnamed')).not.toBeInTheDocument()
  })

  it('labels a deleted appellant as deleted', () => {
    render(
      <AppealContext
        appeal={toModerationAppealSummary(
          makeAppeal({
            user_warning_id: null,
            target_context: null,
            staff_context: {
              appellant: {
                id: 'user-deleted',
                username: null,
                verified_display_name: null,
                profile_image_id: null,
                is_deleted: true,
              },
              original_decision: { internal_reason: null, actor: null },
            },
          }),
        )}
      />,
    )

    expect(screen.getByText('Deleted user')).toBeInTheDocument()
    expect(screen.queryByText('Unnamed user')).not.toBeInTheDocument()
    expect(screen.queryByText('user-deleted')).not.toBeInTheDocument()
    expect(screen.getByText('Unknown')).toBeInTheDocument()
  })

  it('renders a removed post title and public reason as independent context', () => {
    render(
      <AppealContext
        appeal={makeAppeal({
          user_warning_id: null,
          post_id: 'post-1',
          post_removal_kind: 'platform',
          target_context: {
            type: 'post_removal',
            id: 'post-1',
            kind: 'platform',
            title: 'Repeated unsupported claims',
            declared_language: 'ar',
            lingua_rs_detected_language: 'en',
            decided_at: '2026-01-01T00:00:00Z',
            public_reason: 'Repeated unsupported claims',
            community: null,
          },
        })}
      />,
    )

    expect(screen.getAllByText('Repeated unsupported claims')).toHaveLength(2)
    expect(screen.getAllByText('Repeated unsupported claims')[0]).toHaveAttribute('lang', 'ar')
  })
})
