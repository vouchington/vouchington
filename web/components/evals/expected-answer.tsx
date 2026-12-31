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
  const missing =
    grader === 'classifier'
      ? example.expected_labels.filter(
          label => label !== 'none' && !choices.some(choice => choice.key === label),
        ).length
      : 0
  const unavailable =
    missing === 1 ? t('evals.missingQuestion') : t('evals.missingQuestions', { count: missing })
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
        {missing > 0 && <li>{unavailable}</li>}
      </ul>
    )
  }
  const names = example.expected_labels.flatMap(label => {
    const choice = choices.find(item => item.key === label)
    if (!choice && (label === 'none' || grader === 'classifier')) return []
    if (!choice) return [{ label, name: label }]
    return [{ label, name: grader === 'classifier' ? choice.body || choice.title : choice.title }]
  })
  if (!names.length) return <p>{missing ? unavailable : t('evals.noMatch')}</p>
  return (
    <ul className='space-y-1 wrap-anywhere'>
      {names.map(({ label, name }) => (
        <li key={label}>{name}</li>
      ))}
      {missing > 0 && <li>{unavailable}</li>}
    </ul>
  )
}
