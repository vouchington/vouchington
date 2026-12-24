import { codeLabel } from '@/lib/i18n/code-label'
import { EVAL_RUN_STATUS_LABEL_KEYS } from '@/lib/i18n/code-labels/eval-run'
import type { HistoryItem } from '@/types/evals'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogTrigger,
  AlertDialogCancel,
  AlertDialogAction,
  AlertDialogFooter,
} from '@/components/ui/alert-dialog'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
export function Stamp({ value }: { value: string }) {
  const locale = useUiLocale()
  return (
    <time
      className='whitespace-nowrap text-sm text-muted-foreground'
      dateTime={value}
    >
      {new Date(value).toLocaleString(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC',
      })}{' '}
      UTC
    </time>
  )
}
export function Status({ value }: { value: HistoryItem['status'] }) {
  const t = useTranslations()
  return (
    <Badge
      variant={value === 'failed' ? 'destructive' : 'secondary'}
      className={
        value === 'completed'
          ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100'
          : ''
      }
    >
      {codeLabel(EVAL_RUN_STATUS_LABEL_KEYS, value, t)}
    </Badge>
  )
}
export function Archive({
  label,
  name,
  confirm,
  open,
  close,
}: {
  label: string
  name: string
  confirm: () => void
  open?: boolean
  close?: () => void
}) {
  const t = useTranslations()
  return (
    <AlertDialog
      open={open}
      onOpenChange={close}
    >
      {open === undefined && (
        <AlertDialogTrigger asChild>
          <Button
            type='button'
            variant='outline'
            className='text-destructive'
          >
            {label}
          </Button>
        </AlertDialogTrigger>
      )}
      <AlertDialogContent>
        <AlertDialogTitle>{label}?</AlertDialogTitle>
        <AlertDialogDescription className='wrap-anywhere'>{name}</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('evals.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            className='bg-destructive text-destructive-foreground'
            onClick={confirm}
          >
            {t('evals.confirmArchive')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
