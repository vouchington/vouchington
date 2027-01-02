import { cn } from '@/lib/utils'

interface PageHeaderProps {
  actions?: React.ReactNode
  title: string
  description?: string
  dataPw?: string
  titleClassName?: string
}

const titleSizeClassPatterns = [
  /^text-(?:xs|sm|base|lg|xl|[2-9]xl)(?:\/\S+)?$/,
  /^text-\[(?:length:)?(?:-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|r?em|ch|ex|lh|vw|vh|vmin|vmax|cqw|cqh|cqi|cqb|cqmin|cqmax|%)|calc\(.+\)|clamp\(.+\)|min\(.+\)|max\(.+\))\](?:\/\S+)?$/,
  /^text-\(length:[^)]+\)(?:\/\S+)?$/,
]

function hasBaseTitleSize(titleClassName?: string) {
  return (
    titleClassName
      ?.split(/\s+/)
      .some(className => titleSizeClassPatterns.some(pattern => pattern.test(className))) ?? false
  )
}

export function PageHeader({
  title,
  actions,
  description,
  dataPw = 'page-header-title',
  titleClassName,
}: PageHeaderProps) {
  const defaultTitleSize = hasBaseTitleSize(titleClassName) ? 'text-2xl' : 'text-2xl sm:text-3xl'

  return (
    <div
      className={
        actions ? 'sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-3' : undefined
      }
    >
      <h1
        data-pw={dataPw}
        className={cn(defaultTitleSize, 'font-bold', titleClassName)}
      >
        {title}
      </h1>

      {description && (
        <p
          data-pw='page-header-description'
          className='mt-1 text-sm text-muted-foreground sm:col-span-2'
        >
          {description}
        </p>
      )}
      {actions && <div className='mt-3 sm:col-start-2 sm:row-start-1 sm:mt-0'>{actions}</div>}
    </div>
  )
}
