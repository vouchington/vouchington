import { vi } from 'vitest'

vi.mock(
  import('@/components/posts/topic-autocomplete'),
  () =>
    ({
      TopicAutocomplete: ({
        id,
        value,
        onChange,
      }: {
        id?: string
        value: string | null
        onChange: (id: string) => void
      }) => (
        <>
          <input
            aria-label={`${id} value`}
            value={value ?? ''}
            readOnly
          />
          <button
            type='button'
            aria-label={`Select ${id}`}
            onClick={() => onChange(`selected-id-for-${id}`)}
          >
            Select
          </button>
        </>
      ),
    }) as unknown as typeof import('@/components/posts/topic-autocomplete'),
)
