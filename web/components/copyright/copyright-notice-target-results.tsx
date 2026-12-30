import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  copyrightNoticeTargetKey,
  type CopyrightNoticeResolvedTarget,
} from '@/lib/api/client/copyright-notice-targets'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CopyrightNoticeTargetResults({
  disabled,
  instanceId,
  resolvedTargets,
  targets,
  onChange,
  maxTargets,
}: {
  disabled?: boolean
  instanceId: string
  resolvedTargets: CopyrightNoticeResolvedTarget[]
  targets: CopyrightNoticeResolvedTarget[]
  onChange: (targets: CopyrightNoticeResolvedTarget[]) => void
  maxTargets?: number
}) {
  const t = useTranslations()
  const atCap = (count: number) => maxTargets !== undefined && count >= maxTargets

  function toggle(target: CopyrightNoticeResolvedTarget, checked: boolean) {
    if (checked && atCap(targets.length)) return
    onChange(
      checked
        ? [...targets, target]
        : targets.filter(
            selected => copyrightNoticeTargetKey(selected) !== copyrightNoticeTargetKey(target),
          ),
    )
  }

  return (
    <>
      {resolvedTargets.length > 0 && (
        <div
          data-pw='copyright-target-results'
          className='space-y-2'
        >
          {resolvedTargets.map((target, index) => {
            const key = copyrightNoticeTargetKey(target)
            const id = `${instanceId}-copyright-notice-target-${index}`
            const label =
              target.caption.trim() ||
              t('extracted.actions.imageIndex_4107c019', { index: target.order_index + 1 })
            return (
              <Label
                aria-label={t('extracted.actions.hostedImageIndexLabel_4cf64b26', {
                  index: index + 1,
                  label,
                })}
                className='flex items-center gap-2 text-sm'
                htmlFor={id}
                key={key}
              >
                <Checkbox
                  id={id}
                  checked={targets.some(selected => copyrightNoticeTargetKey(selected) === key)}
                  disabled={
                    Boolean(disabled) ||
                    (!targets.some(selected => copyrightNoticeTargetKey(selected) === key) &&
                      atCap(targets.length))
                  }
                  onCheckedChange={checked => toggle(target, checked === true)}
                />
                {label}
              </Label>
            )
          })}
        </div>
      )}
      {maxTargets !== undefined && resolvedTargets.length > maxTargets && (
        <p className='text-sm text-muted-foreground'>
          {t('extracted.actions.aNoticeCanIdentifyUpTo_671a75b8', { count: maxTargets })}
        </p>
      )}
    </>
  )
}
