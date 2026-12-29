import { fireEvent, render, screen } from '@testing-library/react'
import Link from 'next/link'
import type { ReactNode } from 'react'

/** Renders a form next to a site link, as the navigation sits outside every form. */
export function renderWithSiteLink(form: ReactNode) {
  return render(
    <>
      {/* jsdom cannot navigate; the guard listens in the capture phase, before this handler. */}
      <Link
        href='/topics'
        prefetch={false}
        onClick={event => event.preventDefault()}
      >
        Topics link
      </Link>
      {form}
    </>,
  )
}

/** Clicks the link and says whether the page asked before leaving. */
export function askedBeforeLeaving() {
  fireEvent.click(screen.getByText('Topics link'))
  return screen.queryByRole('alertdialog', { name: 'Discard your changes?' }) !== null
}

/** Says whether the page asks before leaving, and answers "Keep editing" if it does. */
export function asksThenStays() {
  const asked = askedBeforeLeaving()
  if (asked) fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
  return asked
}

export function typeInto(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
