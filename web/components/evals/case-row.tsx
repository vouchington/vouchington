import { useTranslations } from '@/lib/i18n/use-translations'
import { EVAL_PRIORITY_LABEL_KEYS } from '@/lib/i18n/code-labels/eval-run'
import { codeLabel } from '@/lib/i18n/code-label'
import { useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Dialog, DialogTitle, DialogContent, DialogDescription } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import { Archive } from './display'
import { Button } from '@/components/ui/button'
import type { Example, Suite } from '@/types/evals'
import { Priority } from './priority'
import { ExpectedAnswer } from './expected-answer'

export function CaseRow({
  grader,
  example,
  edit,
  remove,
  pilot,
  pending,
}: {
  grader: Suite['grader_kind']
  example: Example
  edit?: (data: FormData, saved: () => void) => void
  remove?: () => void
  pilot?: () => void
  pending?: boolean
}) {
  const t = useTranslations()
  const [mode, setMode] = useState<'edit' | 'archive'>()
  const title = example.input_snapshot.title || example.input_snapshot.body.slice(0, 80)
  return (
    <li className='grid gap-3 border-t p-4'>
      <div className='min-w-0 wrap-anywhere'>
        {example.skip_reason && (
          <p className='flex flex-wrap items-center gap-2'>
            <Badge variant='outline'>{t('evals.notRunning')}</Badge>
            <span className='text-muted-foreground'>
              {example.skip_reason === 'rule_action_changed'
                ? t('evals.notRunningRuleActionChanged')
                : t('evals.notRunningSourceDeleted')}
            </span>
          </p>
        )}
        <strong>{example.input_snapshot.title}</strong>
        <p className='line-clamp-3 whitespace-pre-wrap text-muted-foreground'>
          {example.input_snapshot.body}
        </p>
      </div>
      <div className='space-y-1 text-sm'>
        <p className='font-medium'>{t('evals.expectedAnswer')}</p>
        <ExpectedAnswer
          grader={grader}
          example={example}
        />
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <Badge variant='secondary'>
          {codeLabel(EVAL_PRIORITY_LABEL_KEYS, example.priority, t)}
        </Badge>
        {example.required && <Badge variant='outline'>{t('evals.required')}</Badge>}
        <div className='ml-auto flex items-center gap-2'>
          {pilot && (
            <Button
              type='button'
              variant='outline'
              onClick={pilot}
            >
              {t('evals.runPilot')}
            </Button>
          )}
          {edit && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant='ghost'
                  size='icon'
                  aria-label={t('evals.caseActions')}
                  type='button'
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                <DropdownMenuItem onSelect={() => setMode('edit')}>
                  {t('evals.editPriority')}
                </DropdownMenuItem>
                {remove && (
                  <DropdownMenuItem
                    className='text-destructive'
                    onSelect={() => setMode('archive')}
                  >
                    {t('evals.archiveCase')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {edit && (
        <Dialog
          open={mode === 'edit'}
          onOpenChange={() => setMode(undefined)}
        >
          <DialogContent>
            <DialogTitle>{t('evals.editPriority')}</DialogTitle>
            <DialogDescription>{title}</DialogDescription>
            {/* The dialog is outside the page's disabled fieldset. */}
            <fieldset disabled={pending}>
              <form
                className='grid gap-4'
                // Not `action=`: React resets an action form even when the save fails.
                onSubmit={event => {
                  event.preventDefault()
                  edit(new FormData(event.currentTarget), () => setMode(undefined))
                }}
              >
                <Priority example={example} />
                <Button type='submit'>{t('evals.savePriority')}</Button>
              </form>
            </fieldset>
          </DialogContent>
        </Dialog>
      )}
      {remove && (
        <Archive
          label={t('evals.archiveCase')}
          name={title}
          confirm={remove}
          open={mode === 'archive'}
          close={() => setMode(undefined)}
        />
      )}
    </li>
  )
}
