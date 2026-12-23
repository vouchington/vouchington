import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { TagList } from '../tag-list'
import type { EntityRelation } from '@/lib/api/entity-relations'

const t = createTranslator('es', esMessages)
const mockTagItem = vi.fn<VitestLooseMock>()

vi.mock(import('../tag-item'), () => ({
  TagItem: ({ relation, ...props }: { relation: EntityRelation }) => {
    mockTagItem(props)
    return <div data-testid='tag-item'>{relation.object_id}</div>
  },
}))

describe('TagList', () => {
  it('says in the language of the interface that nothing is tagged', () => {
    render(
      <TagList
        t={t}
        relations={[]}
        objectType='topic'
      />,
    )
    expect(screen.getByText('Aún no hay nada etiquetado.')).toBeInTheDocument()
  })

  it('renders a tag item for each relation', () => {
    render(
      <TagList
        t={t}
        relations={[
          {
            id: 'relation-1',
            object_id: 'topic-1',
            created_at: '2026-05-24T00:00:00.000Z',
            created_by_id: 'user-1',
            object_data: {},
          },
        ]}
        electionVotes={{ 'relation-1': { choice: 'confirm' } }}
        objectType='topic'
        showVoting
        isAuthenticated
      />,
    )
    expect(screen.getByTestId('tag-item')).toHaveTextContent('topic-1')
  })

  it('preserves the official-account exemption for structural tag relations by default', () => {
    render(
      <TagList
        t={t}
        relations={[
          {
            id: 'relation-1',
            object_id: 'topic-1',
            created_at: '2026-05-24T00:00:00.000Z',
            created_by_id: 'user-1',
            object_data: {},
          },
        ]}
        objectType='topic'
      />,
    )

    expect(mockTagItem.mock.lastCall?.[0]).toMatchObject({ allowOfficialAccounts: true })
  })
})
