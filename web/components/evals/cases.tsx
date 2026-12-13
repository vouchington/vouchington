import type { Example } from '@/types/evals'
function Priority({ example }: { example?: Example }) {
  return (
    <>
      <label>
        Priority{' '}
        <select
          name='priority'
          defaultValue={example?.priority ?? 'medium'}
        >
          {['critical', 'high', 'medium', 'low'].map(p => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <label>
        <input
          name='required'
          type='checkbox'
          defaultChecked={example?.required}
        />{' '}
        Required
      </label>
    </>
  )
}

export function AddCase({ add, pilot }: { add: (data: FormData) => void; pilot: boolean }) {
  return (
    <form
      className='grid gap-3 rounded-lg border p-4'
      action={add}
    >
      <h3 className='font-semibold'>New case</h3>
      <label>
        Source{' '}
        <select name='kind'>
          <option value='post'>Post ID</option>
          <option value='rss'>Feed item ID</option>
          <option value='custom'>Custom text</option>
        </select>
      </label>
      <label>
        Source ID or text
        <textarea
          className='block w-full'
          name='source'
          required
          maxLength={10000}
        />
      </label>
      <label>
        Classifier question
        <input
          className='block w-full'
          required
          name='rules'
          maxLength={10000}
        />
      </label>
      <label>
        <input
          type='checkbox'
          name='match0'
        />{' '}
        Expected match
      </label>
      <label>
        Second question (optional)
        <input
          name='second'
          className='block w-full'
          maxLength={10000}
        />
      </label>
      <label>
        <input
          type='checkbox'
          name='match1'
        />{' '}
        Expected second match
      </label>
      <div className='flex flex-wrap items-center gap-3'>
        <Priority />
        <button type='submit'>{pilot ? 'Add case and run pilot' : 'Add case'}</button>
      </div>
    </form>
  )
}
export function CaseRow({
  example,
  edit,
  remove,
  pilot,
}: {
  example: Example
  edit?: (data: FormData) => void
  remove?: () => void
  pilot?: () => void
}) {
  return (
    <article className='space-y-2 border-b py-3'>
      <h4 className='font-medium'>
        {example.id.slice(-8)} · {example.input_snapshot.title || 'Example'}
      </h4>
      <p className='line-clamp-3 whitespace-pre-wrap'>{example.input_snapshot.body}</p>
      <p>Expected labels · {example.expected_labels.join(', ') || 'No match'}</p>
      {edit && (
        <form
          className='flex flex-wrap items-center gap-3'
          action={edit}
        >
          <Priority example={example} />
          <button type='submit'>Save priority</button>
          {pilot && (
            <button
              type='button'
              onClick={pilot}
            >
              Run pilot
            </button>
          )}
          {remove && (
            <button
              type='button'
              onClick={remove}
            >
              Archive case
            </button>
          )}
        </form>
      )}
    </article>
  )
}
