import { unstable_rethrow } from 'next/navigation'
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
    unstable_rethrow(err)
    return error
  }
  return render(data)
}
