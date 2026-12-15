import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { NativeSelect } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import type { Example } from '@/types/evals'
function Priority({ example }: { example?: Example }) {
  return (
    <>
      <Label>
        Priority{' '}
        <NativeSelect
          key={example?.priority}
          name='priority'
          defaultValue={example?.priority ?? 'medium'}
        >
          {['critical', 'high', 'medium', 'low'].map(p => (
            <option key={p}>{p}</option>
          ))}
        </NativeSelect>
      </Label>
      <Label>
        <Input
          name='required'
          type='checkbox'
          defaultChecked={example?.required}
        />{' '}
        Required
      </Label>
    </>
  )
}

export function AddCase({ add, pilot }: { add: (form: HTMLFormElement) => void; pilot: boolean }) {
  return (
    <form
      className='grid gap-3 rounded-lg border p-4'
      onSubmit={event => {
        event.preventDefault()
        add(event.currentTarget)
      }}
    >
      <h3 className='font-semibold'>New case</h3>
      <Label>
        Source{' '}
        <NativeSelect name='kind'>
          <option value='post'>Post ID</option>
          <option value='rss'>Feed item ID</option>
          <option value='custom'>Custom text</option>
        </NativeSelect>
      </Label>
      <Label>
        Source ID or text
        <Textarea
          className='block w-full'
          name='source'
          required
          maxLength={10000}
        />
      </Label>
      <Label>
        Candidate key (optional)
        <Input
          className='block w-full'
          name='key0'
          maxLength={128}
        />
      </Label>
      <Label>
        Classifier question
        <Input
          className='block w-full'
          required
          name='rules'
          maxLength={10000}
        />
      </Label>
      <Label>
        <Input
          type='checkbox'
          name='match0'
        />{' '}
        Expected match
      </Label>
      <Label>
        Second question (optional)
        <Input
          name='second'
          className='block w-full'
          maxLength={10000}
        />
      </Label>
      <Label>
        <Input
          type='checkbox'
          name='match1'
        />{' '}
        Expected second match
      </Label>
      <div className='flex flex-wrap items-center gap-3'>
        <Priority />
        <Button type='submit'>{pilot ? 'Add case and run pilot' : 'Add case'}</Button>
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
      <h4 className='font-medium'>{example.input_snapshot.title || 'Example'}</h4>
      <p className='line-clamp-3 whitespace-pre-wrap'>{example.input_snapshot.body}</p>
      <p>Expected labels · {example.expected_labels.join(', ') || 'No match'}</p>
      {edit && (
        <form
          className='flex flex-wrap items-center gap-3'
          action={edit}
        >
          <Priority example={example} />
          <Button type='submit'>Save priority</Button>
          {pilot && (
            <Button
              type='button'
              onClick={pilot}
            >
              Run pilot
            </Button>
          )}
          {remove && (
            <Button
              type='button'
              onClick={remove}
            >
              Archive case
            </Button>
          )}
        </form>
      )}
    </article>
  )
}
