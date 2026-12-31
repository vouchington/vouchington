import { Badge } from '@/components/ui/badge'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Example, Suite } from '@/types/evals'

export function ExpectedAnswer({
  grader,
  example,
}: {
  grader: Suite['grader_kind']
  example: Example
}) {
  const t = useTranslations()
  if (grader === 'story_post') return <p>{t('evals.rubric')}</p>
  const expected = new Set(example.expected_labels)
  const choices = example.candidate_snapshot
  // One or two questions fit whole, each with its answer.
  if (grader === 'classifier' && choices.length > 0 && choices.length <= 2) {
    return (
      <ul className='space-y-1'>
        {choices.map(choice => (
          <li
            key={choice.key}
            className='flex flex-wrap items-baseline gap-2'
          >
            <Badge variant={expected.has(choice.key) ? 'default' : 'outline'}>
              {expected.has(choice.key) ? t('evals.match') : t('evals.noMatch')}
            </Badge>
            <span className='min-w-0 wrap-anywhere'>{choice.body || choice.title}</span>
          </li>
        ))}
      </ul>
    )
  }
  const names = example.expected_labels.flatMap(label => {
    const choice = choices.find(item => item.key === label)
    if (!choice && label === 'none') return []
    if (!choice) return [{ label, name: label }]
    return [{ label, name: grader === 'classifier' ? choice.body || choice.title : choice.title }]
  })
  if (!names.length) return <p>{t('evals.noMatch')}</p>
  if (grader === 'classifier' && !choices.length) {
    return (
      <p>
        {names.length === 1
          ? t('evals.missingQuestion')
          : t('evals.missingQuestions', { count: names.length })}
      </p>
    )
  }
  return (
    <ul className='space-y-1 wrap-anywhere'>
      {names.map(({ label, name }) => (
        <li key={label}>{name}</li>
      ))}
    </ul>
  )
}
