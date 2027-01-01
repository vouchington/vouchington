'use client'
import { useMenuDialog } from '@/components/ui/menu-dialog'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { ReportableEntityType } from '@/lib/api/client/reports'
import { EntityActionIcons } from './entity-action-icons'
import { ReportDialog } from './report-dialog'
import { useAvailableReportReasons } from './report-state'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ReportedNote } from '@/components/shared/reported-note'

interface ItemProps {
  reportedNote?: ReportedNote
  entityType: ReportableEntityType
  entityId: string
}

export function ReportMenuItem({ entityType, entityId, reportedNote }: ItemProps) {
  const t = useTranslations()
  const { canFlagForProof, canReportOrdinary } = useAvailableReportReasons(
    entityType,
    entityId,
    reportedNote?.deliveryId ?? reportedNote?.vouchNoteId,
  )
  const reported = !canFlagForProof && !canReportOrdinary
  /* c8 ignore next -- icon alias is covered by Vitest; selected browser coverage does not visit report menu */
  const ReportIcon = EntityActionIcons.report

  const menu = useMenuDialog()
  return (
    <DropdownMenuItem
      onSelect={() =>
        menu.open(
          <ReportDialog
            reportedNote={reportedNote}
            entityType={entityType}
            entityId={entityId}
            open
            onOpenChange={menu.handleClose}
          />,
        )
      }
      disabled={reported}
      data-pw='report-menu-item'
    >
      <ReportIcon />
      {reported
        ? t('extracted.shared.reportMenuItem.reported_34540bb7')
        : t('extracted.shared.reportMenuItem.report_b6ce788d')}
    </DropdownMenuItem>
  )
}

interface InlineProps {
  entityType: ReportableEntityType
  entityId: string
  isAuthenticated: boolean
  label?: string
}

export function ReportInlineButton({ entityType, entityId, isAuthenticated, label }: InlineProps) {
  if (!isAuthenticated) return null

  return (
    <ReportInlineButtonContent
      entityType={entityType}
      entityId={entityId}
      label={label}
    />
  )
}

function ReportInlineButtonContent({
  entityType,
  entityId,
  label,
}: Omit<InlineProps, 'isAuthenticated'>) {
  const t = useTranslations()
  const didHydrate = useDidHydrate()
  const [open, setOpen] = useState(false)
  const { canFlagForProof, canReportOrdinary } = useAvailableReportReasons(entityType, entityId)
  const reported = !canFlagForProof && !canReportOrdinary
  /* c8 ignore next -- icon alias is covered by Vitest; selected browser coverage does not visit report inline action */
  const ReportIcon = EntityActionIcons.report
  const resolvedLabel = label ?? t('extracted.shared.reportMenuItem.report_b6ce788d')
  const reportedLabel = t('extracted.shared.reportMenuItem.reported_34540bb7')

  return (
    <>
      <Button
        type='button'
        variant='outline'
        size='touchSm'
        onClick={() => setOpen(true)}
        disabled={!didHydrate || reported}
        aria-label={reported ? reportedLabel : resolvedLabel}
        data-pw='report-inline-button'
      >
        <ReportIcon data-icon='inline-start' />
        {reported ? reportedLabel : resolvedLabel}
      </Button>
      <ReportDialog
        entityType={entityType}
        entityId={entityId}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}

interface KebabProps {
  reportedNote?: ReportedNote
  entityType: ReportableEntityType
  entityId: string
  'data-pw'?: string
  /** Sizes the trigger to match the buttons beside it; it stays 44px on touch screens by default. */
  className?: string
}

export function ReportMenuKebab({
  reportedNote,
  entityType,
  entityId,
  'data-pw': dataPw = 'report-menu-kebab-trigger',
  className,
}: KebabProps) {
  /* c8 ignore next -- icon alias is covered by Vitest; selected browser coverage does not visit report kebab */
  const t = useTranslations()
  const MoreActionsIcon = EntityActionIcons.more

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className={cn('min-h-11 min-w-11 p-0', className)}
          aria-label={t('extracted.shared.reportMenuItem.reportActions_4cbeddf2')}
          onClick={e => e.stopPropagation()}
          data-pw={dataPw}
        >
          <MoreActionsIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        <ReportMenuItem
          reportedNote={reportedNote}
          entityType={entityType}
          entityId={entityId}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
