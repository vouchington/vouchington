import type { ReactNode } from 'react'

import { plotX, plotY } from './eval-rates'
export function RateChart({
  title,
  horizontal,
  vertical,
  maximum,
  children,
}: {
  title: string
  horizontal: string
  vertical: string
  maximum?: number
  children: ReactNode
}) {
  return (
    <svg
      viewBox='-54 -36 400 248'
      className='w-full text-base'
      role='img'
      aria-label={title}
      fill='currentColor'
    >
      <text y='-20'>{vertical}</text>
      <path
        d='M0 0V160H320'
        fill='none'
        stroke='currentColor'
      />
      <path
        d='M0 0H320M0 80H320M160 0V160M320 0V160'
        fill='none'
        stroke='currentColor'
        opacity='0.2'
      />
      {[0, 0.5, 1].map(rate => (
        <g key={rate}>
          <text
            x='-8'
            y={plotY(rate)}
            dy='0.35em'
            textAnchor='end'
          >
            {rate * 100}%
          </text>
          <text
            x={plotX(rate)}
            y='182'
            textAnchor='middle'
          >
            {maximum ? rate * maximum : `${rate * 100}%`}
          </text>
        </g>
      ))}
      <text
        x='160'
        y='206'
        textAnchor='middle'
      >
        {horizontal}
      </text>
      {children}
    </svg>
  )
}
