'use client'

import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { IssueWarningDialog } from '@/components/shared/issue-warning-dialog'
import type { IssueUserWarningResponse } from '@/lib/api/client/warnings'
import { accessibleNameWithVisibleText } from '@/lib/a11y/accessible-name-with-visible-text'
import { useTranslations } from '@/lib/i18n/use-translations'

interface ReportRowWarnButtonProps {
  reportId: string
  disabled?: boolean
  onIssued?: (result: IssueUserWarningResponse) => void
}

export function ReportRowWarnButton({
  reportId,
  disabled = false,
  onIssued,
}: ReportRowWarnButtonProps) {
  const t = useTranslations()
  const visibleLabel = t('extracted.admin.reportRowWarnButton.warn_8448814d')
  return (
    <IssueWarningDialog
      reportId={reportId}
      onIssued={onIssued}
    >
      <Button
        size='touchSm'
        variant='outline'
        disabled={disabled}
        data-pw='report-row-warn-button'
        aria-label={accessibleNameWithVisibleText(
          visibleLabel,
          t('extracted.admin.reportRowWarnButton.issueWarningToUserFromThis_56acc226'),
        )}
      >
        <AlertTriangle className='size-4' />
        {visibleLabel}
      </Button>
    </IssueWarningDialog>
  )
}
