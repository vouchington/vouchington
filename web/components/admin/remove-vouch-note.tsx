'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { removeReportedVouchNote } from '@/lib/api/client/reports'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'

export function RemoveVouchNote({ reportId }: { reportId: string }) {
  const t = useTranslations()
  const [saving, setSaving] = useState(false)
  const [removed, setRemoved] = useState(false)
  if (removed) return <output>{t('shared.webSearch.vouch.noteGone')}</output>
  return (
    <Button
      variant='outline'
      disabled={saving}
      onClick={async () => {
        setSaving(true)
        try {
          await removeReportedVouchNote(reportId)
          setRemoved(true)
        } catch (err) {
          onError(err, { fallback: t('shared.webSearch.vouch.failed') })
        } finally {
          setSaving(false)
        }
      }}
    >
      {t('shared.webSearch.vouch.noteRemove')}
    </Button>
  )
}
