import type { ReactNode } from 'react'

export function ExperienceRow({
  label,
  value,
  children,
  'data-pw': dataPw = 'experience-row',
}: {
  label: string
  value?: ReactNode
  children?: ReactNode
  'data-pw'?: string
}) {
  return (
    <div
      className='flex justify-between gap-2 py-1 text-sm'
      data-pw={dataPw}
    >
      <span className='text-muted-foreground shrink-0'>{label}</span>
      <span className='font-medium text-right'>{children === undefined ? value : children}</span>
    </div>
  )
}
