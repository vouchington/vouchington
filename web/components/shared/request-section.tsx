import { unstable_rethrow } from 'next/navigation'
import { ApiError } from '@vouchington/api-client'
import type { ReactNode } from 'react'

interface SectionProps<T> {
  request: Promise<T>
  render: (data: T) => ReactNode
  error: ReactNode
}

export async function RequestSection<T>({ request, render, error }: SectionProps<T>) {
  let data: T
  try {
    data = await request
  } catch (err) {
    // An API 401, 403 or 404 carries Next's notFound digest: it is a failed read, not a signal.
    if (!(err instanceof ApiError)) unstable_rethrow(err)
    return error
  }
  return render(data)
}
