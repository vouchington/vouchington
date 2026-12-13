import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { NativeSelect } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import type { Model } from './use-eval-workspace'
import { getFormText } from '@/lib/form-data'
import { saveEvalKey, removeEvalKey, personalSuite } from '@/lib/api/client/evals'

export function Personal({ model }: { model: Model }) {
  const { workspace, communityId, change, perform, reload } = model
  if (!communityId || !workspace.can_write) return null
  return (
    <section className='space-y-3'>
      {!workspace.slot && (
        <p>
          No active slot. Claim one in moderation settings or use a personal key for a custom
          example.
        </p>
      )}
      {workspace.quota && <p>Community run quota exhausted. Personal runs remain available.</p>}
      {!workspace.keys.length && <p>No personal key saved.</p>}
      <details className='rounded-lg border p-4'>
        <summary>Personal provider keys</summary>
        <p>
          Your provider receives public or custom examples and bills your account. Saving a key
          replaces your existing key for that provider.
        </p>
        {workspace.keys.map(key => (
          <Button
            key={key.id}
            type='button'
            onClick={() => change(() => removeEvalKey(key.id), 'Key removed.')}
          >
            Remove {key.provider} · {key.last_four}
          </Button>
        ))}
        <form
          className='flex flex-wrap gap-2'
          action={data =>
            change(
              () =>
                saveEvalKey(
                  communityId,
                  getFormText(data, 'provider') ?? '',
                  getFormText(data, 'key')?.trim() ?? '',
                ),
              'Key saved.',
            )
          }
        >
          <Label>
            Provider{' '}
            <NativeSelect name='provider'>
              <option value='openai'>OpenAI</option>
              <option value='anthropic'>Anthropic</option>
              <option value='gemini'>Gemini</option>
            </NativeSelect>
          </Label>
          <Label>
            API key{' '}
            <Input
              required
              name='key'
              autoComplete='off'
              type='password'
            />
          </Label>
          <Button type='submit'>Save key</Button>
        </form>
      </details>
      {!workspace.slot && workspace.keys.length > 0 && (
        <form
          className='grid gap-2'
          action={data =>
            perform(async () => {
              const { id } = await personalSuite(
                communityId,
                getFormText(data, 'text') ?? '',
                getFormText(data, 'rule') ?? '',
                data.has('matches'),
              )
              await reload(id)
            }, 'Custom example saved. Choose a personal key to start the run.')
          }
        >
          <Label>
            Custom text
            <Textarea
              name='text'
              required
              maxLength={10000}
            />
          </Label>
          <Label>
            Rule
            <Input
              name='rule'
              required
              maxLength={10000}
            />
          </Label>
          <Label>
            <Input
              type='checkbox'
              name='matches'
            />{' '}
            Expected match
          </Label>
          <Button type='submit'>Create custom set</Button>
        </form>
      )}
    </section>
  )
}
