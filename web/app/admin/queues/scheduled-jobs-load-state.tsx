import { AlertCircle } from 'lucide-react'

export function ScheduledJobsErrorAlert({ error, title }: { error: string; title?: string }) {
  return (
    <div
      className='flex items-center gap-4 rounded-lg border border-red-200 bg-red-50 p-4'
      role='alert'
      aria-live='polite'
    >
      <AlertCircle className='h-6 w-6 flex-shrink-0 text-destructive' />
      <div>
        {title && <h2 className='font-semibold text-red-900'>{title}</h2>}
        <p className='text-red-700'>{error}</p>
      </div>
    </div>
  )
}
