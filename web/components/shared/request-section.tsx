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
  } catch {
    return error
  }
  return render(data)
}
